/* CS2 Coach Interactive SVG Trend Chart Component (v4.0)
 * Bilingual (FA RTL / EN LTR), null-safe, zero external chart libraries.
 * Supports 5 / 10 / 20 match window switching, optional multi-metric switching,
 * linear regression trendlines, clean line breaks on null values (Zero-Hallucination),
 * and full desktop/mobile pointer + keyboard accessibility.
 */
import { esc, getLocale, t, toPersianDigits } from '../core/ui.js';

export const TREND_WINDOWS = Object.freeze([5, 10, 20]);
export const DEFAULT_TREND_WINDOW = 10;

export const TREND_METRIC_PRESETS = Object.freeze({
  adr: Object.freeze({
    key: 'adr',
    labelEn: 'ADR',
    labelFa: 'ADR',
    unit: '',
    decimals: 1,
    lowerBetter: false,
    accent: '#c8f36b',
  }),
  kd: Object.freeze({
    key: 'kd',
    labelEn: 'K/D',
    labelFa: 'K/D',
    unit: '',
    decimals: 2,
    lowerBetter: false,
    accent: '#38bdf8',
  }),
  hs: Object.freeze({
    key: 'hs',
    labelEn: 'HS%',
    labelFa: 'HS%',
    unit: '%',
    decimals: 1,
    lowerBetter: false,
    accent: '#f59e0b',
  }),
  aimRating: Object.freeze({
    key: 'aimRating',
    labelEn: 'Aim Rating',
    labelFa: 'امتیاز ایم',
    unit: '',
    decimals: 1,
    lowerBetter: false,
    accent: '#34d399',
  }),
  ttdMs: Object.freeze({
    key: 'ttdMs',
    labelEn: 'TTD (ms)',
    labelFa: 'واکنش TTD (ms)',
    unit: 'ms',
    decimals: 0,
    lowerBetter: true,
    accent: '#a78bfa',
  }),
  matchRating: Object.freeze({
    key: 'matchRating',
    labelEn: 'Match Rating',
    labelFa: 'امتیاز MatchMind',
    unit: '',
    decimals: 2,
    lowerBetter: false,
    accent: '#f472b6',
  }),
});

const TREND_COPY = Object.freeze({
  en: {
    title: 'Performance Trend',
    subtitle: 'Recent match-by-match trajectory',
    ariaLabel: 'Interactive match performance trend chart',
    windowGroupLabel: 'Match window',
    metricGroupLabel: 'Metric selector',
    lastN: (n) => `${n}`,
    lastNTitle: (n) => `Last ${n} matches`,
    avgLabel: 'Average',
    latestLabel: 'Latest',
    deltaLabel: 'Trend',
    coverageLabel: 'Coverage',
    coverageValue: (valid, total) => `${valid}/${total} matches`,
    trendlineLegend: 'Trend line',
    avgLegend: 'Window avg',
    gapNote: 'Missing values stay blank (never replaced with 0).',
    singlePointNote: 'At least 2 valid matches are needed to draw a trend line.',
    emptyTitle: 'No matches to plot yet',
    emptyDesc: 'Upload or log matches to track your historical trend across 5, 10, and 20 games.',
    unavailableTitle: 'No data for this metric',
    unavailableDesc: 'Selected matches do not contain this metric yet. Newly analyzed demos populate it automatically.',
    matchIndex: (i) => `Match #${i}`,
    winBadge: 'W',
    lossBadge: 'L',
    drawBadge: 'D',
    vsAvg: 'vs avg',
    vsPrev: 'vs prev',
    missingValue: 'No data',
    lowerIsBetter: 'Lower is better',
    hint: 'Hover, tap, or use arrow keys to inspect each match.',
  },
  fa: {
    title: 'نمودار روند عملکرد',
    subtitle: 'مسیر پیشرفت شما در بازی‌های اخیر',
    ariaLabel: 'نمودار خطی تعاملی روند عملکرد مسابقات',
    windowGroupLabel: 'بازهٔ تعداد بازی',
    metricGroupLabel: 'انتخاب شاخص',
    lastN: (n) => toPersianDigits(String(n)),
    lastNTitle: (n) => `${toPersianDigits(String(n))} بازی اخیر`,
    avgLabel: 'میانگین',
    latestLabel: 'آخرین بازی',
    deltaLabel: 'تغییر روند',
    coverageLabel: 'پوشش داده',
    coverageValue: (valid, total) => `${toPersianDigits(String(valid))}/${toPersianDigits(String(total))} بازی`,
    trendlineLegend: 'خط روند',
    avgLegend: 'میانگین بازه',
    gapNote: 'مقادیر ثبت‌نشده خالی می‌مانند (هرگز با صفر پر نمی‌شوند).',
    singlePointNote: 'برای رسم خط روند حداقل به ۲ بازی دارای داده نیاز است.',
    emptyTitle: 'هنوز مسابقه‌ای برای رسم نمودار ثبت نشده است',
    emptyDesc: 'با آپلود یا ثبت مسابقات، روند پیشرفت خود را در بازه‌های ۵، ۱۰ و ۲۰ بازی اخیر ببینید.',
    unavailableTitle: 'داده‌ای برای این شاخص موجود نیست',
    unavailableDesc: 'دموهای این بازه هنوز فاقد این متریک هستند؛ دموهای جدید به‌صورت خودکار این بخش را پر می‌کنند.',
    matchIndex: (i) => `بازی ${toPersianDigits(String(i))}`,
    winBadge: 'برد',
    lossBadge: 'باخت',
    drawBadge: 'مساوی',
    vsAvg: 'نسبت به میانگین',
    vsPrev: 'نسبت به بازی قبل',
    missingValue: 'بدون داده',
    lowerIsBetter: 'مقدار کمتر بهتر است',
    hint: 'برای بررسی هر بازی، روی نقاط هاور یا لمس کنید یا از کلیدهای چپ/راست استفاده کنید.',
  },
});

const CHART_VB_W = 640;
const CHART_VB_H = 236;
const PAD_TOP = 24;
const PAD_RIGHT = 24;
const PAD_BOTTOM = 42;
const PAD_LEFT = 54;
const PLOT_W = CHART_VB_W - PAD_LEFT - PAD_RIGHT;
const PLOT_H = CHART_VB_H - PAD_TOP - PAD_BOTTOM;

let chartInstanceCounter = 0;

function copyText(locale, key, fallback, vars = {}) {
  const safeLocale = locale === 'fa' ? 'fa' : 'en';
  if (typeof getLocale === 'function' && getLocale() === safeLocale) {
    const resolved = t(key, vars, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function sanitizeId(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '');
  if (cleaned) return cleaned.slice(0, 40);
  chartInstanceCounter += 1;
  return `tc${chartInstanceCounter}`;
}

function toFiniteNumber(val) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function parseTimestamp(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  const ms = Date.parse(String(val));
  return Number.isFinite(ms) ? ms : null;
}

function normalizeWindowSize(win) {
  const n = Number(win);
  if (TREND_WINDOWS.includes(n)) return n;
  return DEFAULT_TREND_WINDOW;
}

function formatNumber(value, locale, decimals = 1) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  const factor = Math.pow(10, Math.max(0, decimals));
  const rounded = Math.round(n * factor) / factor;
  const fixed = decimals > 0 ? rounded.toFixed(decimals).replace(/\.0+$/, '') : String(Math.round(rounded));
  const parts = fixed.split('.');
  parts[0] = Number(parts[0]).toLocaleString('en-US');
  const joined = parts.join('.');
  return locale === 'fa' ? toPersianDigits(joined) : joined;
}

function formatMetricValue(value, locale, metricCfg = {}) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  const numStr = formatNumber(n, locale, metricCfg.decimals ?? 1);
  const unit = String(metricCfg.unit || '');
  if (!unit) return numStr;
  if (unit === '%') return locale === 'fa' ? `${numStr}٪` : `${numStr}%`;
  return `${numStr} ${unit}`;
}

function formatSignedMetricDelta(value, locale, metricCfg = {}) {
  const n = toFiniteNumber(value);
  if (n === null) return '—';
  const abs = Math.abs(n);
  const decimals = metricCfg.decimals ?? 1;
  const epsilon = decimals === 0 ? 0.5 : 0.05;
  if (abs < epsilon) {
    return formatMetricValue(0, locale, metricCfg);
  }
  const sign = n > 0 ? '+' : '−';
  return `${sign}${formatMetricValue(abs, locale, metricCfg)}`;
}

function formatShortDate(rawDate, locale) {
  const ts = parseTimestamp(rawDate);
  if (ts === null) return '';
  try {
    const dt = new Date(ts);
    const fmt = new Intl.DateTimeFormat(locale === 'fa' ? 'fa-IR' : 'en-US', {
      month: 'short',
      day: 'numeric',
    });
    return fmt.format(dt);
  } catch {
    return '';
  }
}

function resolveResultCode(raw) {
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return '';
  if (s === 'W' || s === 'WIN' || s === 'WON' || s === 'VICTORY') return 'W';
  if (s === 'L' || s === 'LOSS' || s === 'LOST' || s === 'DEFEAT') return 'L';
  if (s === 'D' || s === 'T' || s === 'DRAW' || s === 'TIE' || s === 'TIED') return 'D';
  return '';
}

function getMetricLabel(metricCfg, locale) {
  if (!metricCfg) return '';
  const customLabel = locale === 'fa' ? (metricCfg.labelFa || metricCfg.label) : (metricCfg.labelEn || metricCfg.label);
  if (metricCfg.key) {
    const i18nKey = `trendChart.metrics.${metricCfg.key}`;
    const resolved = copyText(locale, i18nKey, '');
    if (resolved) return resolved;
  }
  return String(customLabel || metricCfg.key || '');
}

/**
 * Computes ordinary least squares linear trend across non-null points.
 * Returns null if fewer than 2 valid points exist.
 */
export function computeLinearTrend(points) {
  if (!Array.isArray(points)) return null;
  const valid = [];
  for (let i = 0; i < points.length; i += 1) {
    const p = points[i];
    if (!p) continue;
    const x = toFiniteNumber(p.x !== undefined ? p.x : p.index);
    const y = toFiniteNumber(p.y !== undefined ? p.y : p.value);
    if (x !== null && y !== null) valid.push({ x, y });
  }
  if (valid.length < 2) return null;

  const n = valid.length;
  let sumX = 0;
  let sumY = 0;
  let sumXY = 0;
  let sumXX = 0;
  for (const pt of valid) {
    sumX += pt.x;
    sumY += pt.y;
    sumXY += pt.x * pt.y;
    sumXX += pt.x * pt.x;
  }

  const denom = n * sumXX - sumX * sumX;
  const slope = Math.abs(denom) > 1e-12 ? (n * sumXY - sumX * sumY) / denom : 0;
  const intercept = (sumY - slope * sumX) / n;

  const firstX = valid[0].x;
  const lastX = valid[valid.length - 1].x;
  const startY = slope * firstX + intercept;
  const endY = slope * lastX + intercept;

  const meanY = sumY / n;
  let ssTot = 0;
  let ssRes = 0;
  for (const pt of valid) {
    const pred = slope * pt.x + intercept;
    ssTot += (pt.y - meanY) * (pt.y - meanY);
    ssRes += (pt.y - pred) * (pt.y - pred);
  }
  const r2 = ssTot > 1e-12 ? Math.max(0, Math.min(1, 1 - ssRes / ssTot)) : 0;

  return {
    slope,
    intercept,
    firstX,
    lastX,
    startY,
    endY,
    deltaTotal: endY - startY,
    r2,
  };
}

/**
 * Normalizes raw match items into a window-sliced, null-safe series for SVG plotting.
 * Missing/non-finite values remain strictly `null` (never coerced to 0).
 */
export function normalizeTrendSeries(items, options = {}) {
  const list = Array.isArray(items) ? items : [];
  const windowSize = normalizeWindowSize(options.windowSize);
  const lowerBetter = Boolean(options.lowerBetter);
  const sortByDate = options.sortByDate !== false;
  const valueGetter = typeof options.valueGetter === 'function'
    ? options.valueGetter
    : (item) => (item && typeof item === 'object' ? item.value : item);

  const normalizedAll = list.map((item, rawIdx) => {
    const isObj = item && typeof item === 'object';
    const rawVal = valueGetter(item, rawIdx);
    const value = toFiniteNumber(rawVal);
    const dateRaw = isObj ? (item.date ?? item.playedAt ?? item.createdAt ?? item.timestamp ?? null) : null;
    const timestamp = parseTimestamp(dateRaw);
    const mapName = isObj ? String(item.mapName || item.map || '').trim() : '';
    const score = isObj ? String(item.score || '').trim() : '';
    const label = isObj ? String(item.label || item.shortLabel || mapName || '').trim() : '';
    const result = isObj ? resolveResultCode(item.result) : '';
    const id = isObj && item.id !== undefined ? String(item.id) : `m-${rawIdx}`;
    const note = isObj ? String(item.note || item.meta || '').trim() : '';
    return {
      rawIdx,
      id,
      value,
      date: dateRaw,
      timestamp,
      mapName,
      score,
      label,
      result,
      note,
    };
  });

  if (sortByDate) {
    const datedCount = normalizedAll.filter((p) => p.timestamp !== null).length;
    if (datedCount >= Math.max(2, Math.floor(normalizedAll.length * 0.6))) {
      normalizedAll.sort((a, b) => {
        if (a.timestamp !== null && b.timestamp !== null && a.timestamp !== b.timestamp) {
          return a.timestamp - b.timestamp;
        }
        return a.rawIdx - b.rawIdx;
      });
    }
  }

  const sliced = normalizedAll.length > windowSize
    ? normalizedAll.slice(normalizedAll.length - windowSize)
    : normalizedAll.slice();

  const points = sliced.map((p, index) => ({
    ...p,
    index,
    matchNumber: normalizedAll.length - sliced.length + index + 1,
  }));

  const validPoints = points.filter((p) => p.value !== null);
  const validValues = validPoints.map((p) => p.value);
  const validCount = validPoints.length;
  const totalCount = points.length;

  let min = null;
  let max = null;
  let avg = null;
  let latest = null;
  let earliest = null;
  let delta = null;
  let deltaPct = null;
  let trend = null;
  let trendDirection = 'insufficient';

  if (validCount > 0) {
    min = Math.min(...validValues);
    max = Math.max(...validValues);
    avg = validValues.reduce((sum, v) => sum + v, 0) / validCount;
    earliest = validPoints[0].value;
    latest = validPoints[validCount - 1].value;
  }

  if (validCount >= 2) {
    trend = computeLinearTrend(validPoints.map((p) => ({ x: p.index, y: p.value })));
    delta = trend ? trend.deltaTotal : (latest - earliest);
    if (Math.abs(earliest) > 1e-9) {
      deltaPct = (delta / Math.abs(earliest)) * 100;
    }
    const flatThreshold = Math.max(0.01, (max - min) * 0.04, Math.abs(avg || 0) * 0.01);
    if (Math.abs(delta) <= flatThreshold) {
      trendDirection = 'flat';
    } else if (lowerBetter ? delta < 0 : delta > 0) {
      trendDirection = 'improving';
    } else {
      trendDirection = 'declining';
    }
  }

  return {
    windowSize,
    totalAvailable: normalizedAll.length,
    totalCount,
    validCount,
    hasData: validCount > 0,
    canDrawLine: validCount >= 2,
    min,
    max,
    avg,
    latest,
    earliest,
    delta,
    deltaPct,
    trend,
    trendDirection,
    lowerBetter,
    points,
    validPoints,
  };
}

function computeNiceYBounds(minVal, maxVal, lowerBetter = false) {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) {
    return { yMin: 0, yMax: 100, ticks: [0, 25, 50, 75, 100] };
  }
  let lo = minVal;
  let hi = maxVal;
  if (Math.abs(hi - lo) < 1e-6) {
    const pad = Math.max(Math.abs(lo) * 0.15, lowerBetter ? 20 : 1);
    lo = Math.max(0, lo - pad);
    hi = hi + pad;
  } else {
    const span = hi - lo;
    lo = Math.max(0, lo - span * 0.18);
    hi = hi + span * 0.18;
  }
  const rawStep = (hi - lo) / 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(Math.max(rawStep, 1e-6))));
  const normalized = rawStep / magnitude;
  let niceFactor = 1;
  if (normalized <= 1.2) niceFactor = 1;
  else if (normalized <= 2.5) niceFactor = 2;
  else if (normalized <= 5.5) niceFactor = 5;
  else niceFactor = 10;
  const step = niceFactor * magnitude;
  const yMin = Math.max(0, Math.floor(lo / step) * step);
  const yMax = Math.ceil(hi / step) * step;
  const finalMax = yMax <= yMin ? yMin + step * 4 : yMax;
  const ticks = [];
  for (let v = yMin; v <= finalMax + step * 0.001 && ticks.length < 7; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
  }
  return { yMin, yMax: finalMax, ticks };
}

function buildSegmentedPaths(coords) {
  const lineSegments = [];
  const areaSegments = [];
  let current = [];

  const flush = () => {
    if (current.length >= 2) {
      const lineD = current
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`)
        .join(' ');
      lineSegments.push(lineD);
      const baseY = (PAD_TOP + PLOT_H).toFixed(1);
      const firstX = current[0].x.toFixed(1);
      const lastX = current[current.length - 1].x.toFixed(1);
      areaSegments.push(`${lineD} L${lastX},${baseY} L${firstX},${baseY} Z`);
    }
    current = [];
  };

  for (const pt of coords) {
    if (pt.isValid) {
      current.push(pt);
    } else {
      flush();
    }
  }
  flush();

  return { lineSegments, areaSegments };
}

function resolveMetricConfig(input, options) {
  const metricsList = Array.isArray(options?.metrics) ? options.metrics : [];
  if (metricsList.length > 0) {
    const requestedKey = options?.activeMetric || options?.metricKey || '';
    const match = metricsList.find((m) => m && m.key === requestedKey) || metricsList[0];
    const preset = TREND_METRIC_PRESETS[match.key] || {};
    return {
      ...preset,
      ...match,
      key: String(match.key || 'value'),
      accent: String(match.accent || preset.accent || options?.accent || '#c8f36b'),
      decimals: Number.isFinite(Number(match.decimals)) ? Number(match.decimals) : (preset.decimals ?? 1),
      lowerBetter: match.lowerBetter !== undefined ? Boolean(match.lowerBetter) : Boolean(preset.lowerBetter),
      unit: match.unit !== undefined ? String(match.unit) : String(preset.unit || ''),
    };
  }
  const key = String(options?.metricKey || options?.metric || 'value');
  const preset = TREND_METRIC_PRESETS[key] || {};
  return {
    key,
    labelEn: options?.metricLabel || preset.labelEn || key,
    labelFa: options?.metricLabel || preset.labelFa || key,
    unit: options?.unit !== undefined ? String(options.unit) : String(preset.unit || ''),
    decimals: Number.isFinite(Number(options?.decimals)) ? Number(options.decimals) : (preset.decimals ?? 1),
    lowerBetter: options?.lowerBetter !== undefined ? Boolean(options.lowerBetter) : Boolean(preset.lowerBetter),
    accent: String(options?.accent || preset.accent || '#c8f36b'),
  };
}

function resolveItemsForMetric(input, metricCfg) {
  if (Array.isArray(input)) {
    return input;
  }
  if (input && typeof input === 'object') {
    const seriesMap = input.seriesByMetric && typeof input.seriesByMetric === 'object'
      ? input.seriesByMetric
      : input;
    if (Array.isArray(seriesMap[metricCfg.key])) {
      return seriesMap[metricCfg.key];
    }
    if (Array.isArray(input.items)) return input.items;
    if (Array.isArray(input.matches)) return input.matches;
  }
  return [];
}

function buildValueGetter(metricCfg, options) {
  if (typeof options?.valueGetter === 'function') {
    return (item, idx) => options.valueGetter(item, metricCfg.key, idx);
  }
  return (item) => {
    if (!item || typeof item !== 'object') return item;
    if (item.values && typeof item.values === 'object' && metricCfg.key in item.values) {
      return item.values[metricCfg.key];
    }
    if (item.metrics && typeof item.metrics === 'object' && metricCfg.key in item.metrics) {
      return item.metrics[metricCfg.key];
    }
    if (metricCfg.key in item) {
      return item[metricCfg.key];
    }
    if ('value' in item) {
      return item.value;
    }
    return null;
  };
}

function getResultLabel(code, locale, dict) {
  if (code === 'W') return copyText(locale, 'trendChart.winBadge', dict.winBadge);
  if (code === 'L') return copyText(locale, 'trendChart.lossBadge', dict.lossBadge);
  if (code === 'D') return copyText(locale, 'trendChart.drawBadge', dict.drawBadge);
  return '';
}

function pickTickStep(count) {
  if (count <= 7) return 1;
  if (count <= 12) return 2;
  return 4;
}

function buildTooltipRecord(point, series, metricCfg, locale, dict) {
  const shortDate = formatShortDate(point.date, locale);
  const titleParts = [
    copyText(locale, 'trendChart.matchIndex', dict.matchIndex(point.matchNumber), { n: point.matchNumber }),
  ];
  if (point.mapName) titleParts.push(point.mapName);
  const valueText = point.value !== null
    ? formatMetricValue(point.value, locale, metricCfg)
    : copyText(locale, 'trendChart.missingValue', dict.missingValue);

  const metaParts = [];
  if (shortDate) metaParts.push(shortDate);
  if (point.score) metaParts.push(locale === 'fa' ? toPersianDigits(point.score) : point.score);
  if (point.value !== null && series.avg !== null) {
    const diffAvg = point.value - series.avg;
    const vsAvgLbl = copyText(locale, 'trendChart.vsAvg', dict.vsAvg);
    metaParts.push(`${formatSignedMetricDelta(diffAvg, locale, metricCfg)} ${vsAvgLbl}`);
  }
  if (point.note) metaParts.push(point.note);

  return {
    index: point.index,
    id: point.id,
    isValid: point.value !== null,
    title: titleParts.join(' · '),
    value: valueText,
    result: point.result,
    resultLabel: getResultLabel(point.result, locale, dict),
    meta: metaParts.join(' · '),
  };
}

function renderInnerChartMarkup(input, options = {}) {
  const locale = options?.locale === 'fa' ? 'fa' : (options?.locale === 'en' ? 'en' : getLocale());
  const dict = TREND_COPY[locale];
  const chartId = sanitizeId(options?.chartId);
  const windowSize = normalizeWindowSize(options?.windowSize);
  const showWindowSwitcher = options?.showWindowSwitcher !== false;
  const showTrendline = options?.showTrendline !== false;
  const showAverage = options?.showAverage !== false;
  const showHeader = options?.showHeader !== false;
  const showKpis = options?.showKpis !== false;
  const compact = Boolean(options?.compact);

  const metricsRaw = Array.isArray(options?.metrics) ? options.metrics : [];
  const normalizedMetrics = metricsRaw.map((m) => {
    const preset = TREND_METRIC_PRESETS[m.key] || {};
    return {
      ...preset,
      ...m,
      key: String(m.key || 'value'),
      accent: String(m.accent || preset.accent || '#c8f36b'),
      decimals: Number.isFinite(Number(m.decimals)) ? Number(m.decimals) : (preset.decimals ?? 1),
      lowerBetter: m.lowerBetter !== undefined ? Boolean(m.lowerBetter) : Boolean(preset.lowerBetter),
      unit: m.unit !== undefined ? String(m.unit) : String(preset.unit || ''),
    };
  });

  const metricCfg = resolveMetricConfig(input, { ...options, metrics: normalizedMetrics });
  const rawItems = resolveItemsForMetric(input, metricCfg);
  const series = normalizeTrendSeries(rawItems, {
    windowSize,
    lowerBetter: metricCfg.lowerBetter,
    sortByDate: options?.sortByDate !== false,
    valueGetter: buildValueGetter(metricCfg, options),
  });

  const title = String(options?.title || copyText(locale, 'trendChart.title', dict.title));
  const subtitle = options?.subtitle !== undefined
    ? String(options.subtitle || '')
    : copyText(locale, 'trendChart.subtitle', dict.subtitle);
  const metricDisplayLabel = getMetricLabel(metricCfg, locale);

  const windowSwitcherHtml = showWindowSwitcher
    ? `
      <div class="cs2-trend__windows" role="group" aria-label="${esc(copyText(locale, 'trendChart.windowGroupLabel', dict.windowGroupLabel))}">
        ${TREND_WINDOWS.map((w) => {
          const active = w === windowSize;
          const lbl = copyText(locale, 'trendChart.lastN', dict.lastN(w), { n: w });
          const titleTxt = copyText(locale, 'trendChart.lastNTitle', dict.lastNTitle(w), { n: w });
          return `<button type="button" class="cs2-trend__win-btn${active ? ' is-active' : ''}" data-trend-window="${w}" aria-pressed="${active ? 'true' : 'false'}" title="${esc(titleTxt)}">${esc(lbl)}</button>`;
        }).join('')}
      </div>`
    : '';

  const metricSwitcherHtml = normalizedMetrics.length > 1
    ? `
      <div class="cs2-trend__metrics" role="tablist" aria-label="${esc(copyText(locale, 'trendChart.metricGroupLabel', dict.metricGroupLabel))}">
        ${normalizedMetrics.map((m) => {
          const active = m.key === metricCfg.key;
          const mLabel = getMetricLabel(m, locale);
          return `<button type="button" role="tab" class="cs2-trend__metric-btn${active ? ' is-active' : ''}" data-trend-metric="${esc(m.key)}" aria-selected="${active ? 'true' : 'false'}" style="--tc-btn-accent:${esc(m.accent)}">${esc(mLabel)}</button>`;
        }).join('')}
      </div>`
    : '';

  const controlsHtml = (metricSwitcherHtml || windowSwitcherHtml)
    ? `<div class="cs2-trend__controls">${metricSwitcherHtml}${windowSwitcherHtml}</div>`
    : '';

  const headerHtml = showHeader
    ? `
      <header class="cs2-trend__head">
        <div class="cs2-trend__titles">
          <h3 class="cs2-trend__title">${esc(title)}</h3>
          ${subtitle ? `<p class="cs2-trend__sub">${esc(subtitle)}${metricCfg.lowerBetter ? ` · ${esc(copyText(locale, 'trendChart.lowerIsBetter', dict.lowerIsBetter))}` : ''}</p>` : ''}
        </div>
        ${controlsHtml}
      </header>`
    : controlsHtml;

  if (!series.hasData) {
    const isTotalEmpty = series.totalAvailable === 0;
    const emptyTitle = isTotalEmpty
      ? String(options?.emptyTitle || copyText(locale, 'trendChart.emptyTitle', dict.emptyTitle))
      : String(options?.unavailableTitle || copyText(locale, 'trendChart.unavailableTitle', dict.unavailableTitle));
    const emptyDesc = isTotalEmpty
      ? String(options?.emptyDesc || copyText(locale, 'trendChart.emptyDesc', dict.emptyDesc))
      : String(options?.unavailableDesc || copyText(locale, 'trendChart.unavailableDesc', dict.unavailableDesc));

    return {
      locale,
      chartId,
      available: false,
      windowSize,
      metricKey: metricCfg.key,
      accent: metricCfg.accent,
      payload: {
        locale,
        windowSize,
        metricKey: metricCfg.key,
        initialIndex: null,
        points: [],
      },
      html: `
        ${headerHtml}
        <div class="cs2-trend__empty" data-trend-empty="${isTotalEmpty ? 'no-matches' : 'no-metric'}">
          <div class="cs2-trend__empty-grid dir-ltr" aria-hidden="true">
            <svg viewBox="0 0 320 88" class="cs2-trend__empty-svg" focusable="false">
              <line x1="8" y1="20" x2="312" y2="20" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 5" />
              <line x1="8" y1="44" x2="312" y2="44" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3 5" />
              <line x1="8" y1="68" x2="312" y2="68" stroke="rgba(148,163,184,0.14)" stroke-dasharray="3 5" />
              <path d="M16 58 L76 48 L136 52 L196 34 L256 40 L304 28" fill="none" stroke="rgba(148,163,184,0.22)" stroke-width="2" stroke-dasharray="5 5" />
            </svg>
          </div>
          <div class="cs2-trend__empty-copy">
            <strong class="cs2-trend__empty-title">${esc(emptyTitle)}</strong>
            <p class="cs2-trend__empty-desc">${esc(emptyDesc)}</p>
          </div>
        </div>`,
    };
  }

  const { yMin, yMax, ticks } = computeNiceYBounds(series.min, series.max, metricCfg.lowerBetter);
  const ySpan = Math.max(1e-6, yMax - yMin);
  const mapX = (index) => {
    if (series.totalCount <= 1) return PAD_LEFT + PLOT_W / 2;
    return PAD_LEFT + (index / (series.totalCount - 1)) * PLOT_W;
  };
  const mapY = (val) => PAD_TOP + (1 - (val - yMin) / ySpan) * PLOT_H;

  const coords = series.points.map((p) => ({
    ...p,
    x: mapX(p.index),
    y: p.value !== null ? mapY(p.value) : null,
    isValid: p.value !== null,
  }));

  const { lineSegments, areaSegments } = buildSegmentedPaths(coords);
  const hasGaps = series.validCount < series.totalCount;
  const gradId = `cs2-tc-grad-${chartId}`;
  const tickStep = pickTickStep(series.totalCount);

  const avgY = showAverage && series.avg !== null ? mapY(series.avg) : null;
  const showTrendEl = showTrendline && series.trend && series.validCount >= 2;
  const trendX1 = showTrendEl ? mapX(series.trend.firstX) : 0;
  const trendX2 = showTrendEl ? mapX(series.trend.lastX) : 0;
  const trendY1 = showTrendEl ? Math.max(PAD_TOP, Math.min(PAD_TOP + PLOT_H, mapY(series.trend.startY))) : 0;
  const trendY2 = showTrendEl ? Math.max(PAD_TOP, Math.min(PAD_TOP + PLOT_H, mapY(series.trend.endY))) : 0;

  const trendColor =
    series.trendDirection === 'improving'
      ? '#34d399'
      : series.trendDirection === 'declining'
        ? '#ff6269'
        : '#94a3b8';

  const latestValidPoint = series.validPoints[series.validPoints.length - 1];
  const initialIndex =
    Number.isInteger(options?.activeIndex) && series.points[options.activeIndex]
      ? options.activeIndex
      : latestValidPoint.index;

  const tooltipRecords = series.points.map((p) => buildTooltipRecord(p, series, metricCfg, locale, dict));
  const initialTip = tooltipRecords[initialIndex] || tooltipRecords[latestValidPoint.index];

  const deltaToneClass =
    series.trendDirection === 'improving'
      ? 'is-positive'
      : series.trendDirection === 'declining'
        ? 'is-negative'
        : 'is-neutral';

  const deltaArrow =
    series.delta === null
      ? ''
      : series.trendDirection === 'flat'
        ? '→ '
        : (series.delta > 0 ? '↗ ' : '↘ ');

  const kpisHtml = showKpis
    ? `
      <div class="cs2-trend__kpis">
        <div class="cs2-trend__kpi">
          <span class="cs2-trend__kpi-label">${esc(copyText(locale, 'trendChart.avgLabel', dict.avgLabel))}</span>
          <strong class="cs2-trend__kpi-val num" data-trend-avg>${esc(formatMetricValue(series.avg, locale, metricCfg))}</strong>
        </div>
        <div class="cs2-trend__kpi">
          <span class="cs2-trend__kpi-label">${esc(copyText(locale, 'trendChart.latestLabel', dict.latestLabel))}</span>
          <strong class="cs2-trend__kpi-val num" data-trend-latest>${esc(formatMetricValue(series.latest, locale, metricCfg))}</strong>
        </div>
        <div class="cs2-trend__kpi">
          <span class="cs2-trend__kpi-label">${esc(copyText(locale, 'trendChart.deltaLabel', dict.deltaLabel))}</span>
          <strong class="cs2-trend__kpi-val num ${deltaToneClass}" data-trend-delta>${series.delta !== null ? esc(`${deltaArrow}${formatSignedMetricDelta(series.delta, locale, metricCfg)}`) : '—'}</strong>
        </div>
        ${hasGaps ? `
        <div class="cs2-trend__kpi">
          <span class="cs2-trend__kpi-label">${esc(copyText(locale, 'trendChart.coverageLabel', dict.coverageLabel))}</span>
          <strong class="cs2-trend__kpi-val num" data-trend-coverage>${esc(copyText(locale, 'trendChart.coverageValue', dict.coverageValue(series.validCount, series.totalCount), { valid: series.validCount, total: series.totalCount }))}</strong>
        </div>` : ''}
      </div>`
    : '';

  const yGridHtml = ticks.map((tickVal) => {
    const y = mapY(tickVal).toFixed(1);
    const hasHundredths = Math.abs(Math.round(tickVal * 10) - tickVal * 10) > 1e-4;
    const tickDecimals = metricCfg.decimals === 0
      ? 0
      : (Math.abs(tickVal - Math.round(tickVal)) < 1e-4 ? 0 : (metricCfg.decimals >= 2 && hasHundredths ? 2 : 1));
    const label = formatNumber(tickVal, locale, tickDecimals);
    return `
      <g class="cs2-trend__grid-row">
        <line x1="${PAD_LEFT}" y1="${y}" x2="${CHART_VB_W - PAD_RIGHT}" y2="${y}" class="cs2-trend__grid-line" />
        <text x="${PAD_LEFT - 10}" y="${(Number(y) + 4).toFixed(1)}" text-anchor="end" class="cs2-trend__axis-text">${esc(label)}</text>
      </g>`;
  }).join('');

  const xTicksHtml = coords.map((pt, idx) => {
    const isEdge = idx === 0 || idx === coords.length - 1;
    if (!isEdge && idx % tickStep !== 0) return '';
    const shortDate = formatShortDate(pt.date, locale);
    const rawLbl = shortDate || pt.label || `#${pt.matchNumber}`;
    const displayLbl = rawLbl.length > 9 ? `${rawLbl.slice(0, 8)}…` : rawLbl;
    const anchor = idx === 0 ? 'start' : (idx === coords.length - 1 ? 'end' : 'middle');
    return `<text x="${pt.x.toFixed(1)}" y="${CHART_VB_H - 14}" text-anchor="${anchor}" class="cs2-trend__axis-text cs2-trend__axis-x">${esc(displayLbl)}</text>`;
  }).join('');

  const pointsHtml = coords.map((pt) => {
    const rec = tooltipRecords[pt.index];
    const isInitial = pt.index === initialIndex;
    const aria = `${rec.title}: ${rec.value}`;
    if (!pt.isValid) {
      const yNull = (PAD_TOP + PLOT_H).toFixed(1);
      return `
        <g class="cs2-trend__point is-null${isInitial ? ' is-active' : ''}" data-trend-index="${pt.index}" data-trend-valid="0" tabindex="0" role="button" aria-pressed="${isInitial ? 'true' : 'false'}" aria-label="${esc(aria)}">
          <title>${esc(aria)}</title>
          <circle cx="${pt.x.toFixed(1)}" cy="${yNull}" r="12" fill="transparent" />
          <line x1="${(pt.x - 3).toFixed(1)}" y1="${yNull}" x2="${(pt.x + 3).toFixed(1)}" y2="${yNull}" class="cs2-trend__null-tick" />
        </g>`;
    }
    const dotClass = pt.result === 'W' ? ' is-win' : (pt.result === 'L' ? ' is-loss' : '');
    return `
      <g class="cs2-trend__point${dotClass}${isInitial ? ' is-active' : ''}" data-trend-index="${pt.index}" data-trend-valid="1" data-point-x="${pt.x.toFixed(1)}" data-point-y="${pt.y.toFixed(1)}" tabindex="0" role="button" aria-pressed="${isInitial ? 'true' : 'false'}" aria-label="${esc(aria)}">
        <title>${esc(aria)}</title>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="16" fill="transparent" class="cs2-trend__hit" />
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isInitial ? '6.5' : '4.5'}" class="cs2-trend__dot-halo" />
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="${isInitial ? '4.5' : '3.5'}" class="cs2-trend__dot" />
      </g>`;
  }).join('');

  const svgAria = `${copyText(locale, 'trendChart.ariaLabel', dict.ariaLabel)}${metricDisplayLabel ? ` — ${metricDisplayLabel}` : ''}`;

  const svgMarkup = `
    <svg class="cs2-trend__svg" viewBox="0 0 ${CHART_VB_W} ${CHART_VB_H}" role="img" aria-label="${esc(svgAria)}" focusable="false">
      <defs>
        <linearGradient id="${esc(gradId)}" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${esc(metricCfg.accent)}" stop-opacity="0.28" />
          <stop offset="100%" stop-color="${esc(metricCfg.accent)}" stop-opacity="0.01" />
        </linearGradient>
      </defs>

      <!-- Y Grid & Axis Labels -->
      ${yGridHtml}

      <!-- Baseline -->
      <line x1="${PAD_LEFT}" y1="${(PAD_TOP + PLOT_H).toFixed(1)}" x2="${CHART_VB_W - PAD_RIGHT}" y2="${(PAD_TOP + PLOT_H).toFixed(1)}" class="cs2-trend__baseline" />

      <!-- Area fill segments (broken on null points) -->
      ${areaSegments.map((d) => `<path d="${d}" fill="url(#${esc(gradId)})" class="cs2-trend__area" aria-hidden="true" />`).join('')}

      <!-- Average Reference Line -->
      ${avgY !== null ? `<line x1="${PAD_LEFT}" y1="${avgY.toFixed(1)}" x2="${CHART_VB_W - PAD_RIGHT}" y2="${avgY.toFixed(1)}" class="cs2-trend__avg-line" aria-hidden="true" />` : ''}

      <!-- Linear Regression Trendline -->
      ${showTrendEl ? `<line x1="${trendX1.toFixed(1)}" y1="${trendY1.toFixed(1)}" x2="${trendX2.toFixed(1)}" y2="${trendY2.toFixed(1)}" class="cs2-trend__trendline" stroke="${esc(trendColor)}" aria-hidden="true" />` : ''}

      <!-- Data Polyline Segments (strictly broken on null points) -->
      ${lineSegments.map((d) => `<path d="${d}" fill="none" stroke="${esc(metricCfg.accent)}" class="cs2-trend__line" stroke-linejoin="round" stroke-linecap="round" />`).join('')}

      <!-- Hover Crosshair Line (updated by JS interactions) -->
      <line x1="${coords[initialIndex]?.x.toFixed(1) || PAD_LEFT}" y1="${PAD_TOP}" x2="${coords[initialIndex]?.x.toFixed(1) || PAD_LEFT}" y2="${(PAD_TOP + PLOT_H).toFixed(1)}" class="cs2-trend__crosshair" data-trend-crosshair aria-hidden="true" />

      <!-- Interactive Match Points -->
      ${pointsHtml}

      <!-- X Axis Labels -->
      ${xTicksHtml}
    </svg>`;

  const legendItems = [
    `<span class="cs2-trend__legend-item"><span class="cs2-trend__legend-swatch" style="background-color:${esc(metricCfg.accent)}" aria-hidden="true"></span>${esc(metricDisplayLabel)}</span>`,
  ];
  if (avgY !== null) {
    legendItems.push(`<span class="cs2-trend__legend-item"><span class="cs2-trend__legend-dash cs2-trend__legend-dash--avg" aria-hidden="true"></span>${esc(copyText(locale, 'trendChart.avgLegend', dict.avgLegend))}</span>`);
  }
  if (showTrendEl) {
    legendItems.push(`<span class="cs2-trend__legend-item"><span class="cs2-trend__legend-dash" style="border-block-start-color:${esc(trendColor)}" aria-hidden="true"></span>${esc(copyText(locale, 'trendChart.trendlineLegend', dict.trendlineLegend))}</span>`);
  }

  const noteText = !series.canDrawLine
    ? copyText(locale, 'trendChart.singlePointNote', dict.singlePointNote)
    : (hasGaps ? copyText(locale, 'trendChart.gapNote', dict.gapNote) : copyText(locale, 'trendChart.hint', dict.hint));

  const payload = {
    locale,
    windowSize,
    metricKey: metricCfg.key,
    accent: metricCfg.accent,
    initialIndex,
    points: tooltipRecords,
  };

  const tipResultHtml = initialTip?.resultLabel
    ? `<span class="cs2-trend__tip-res is-${esc(initialTip.result.toLowerCase())}" data-tip-result>${esc(initialTip.resultLabel)}</span>`
    : `<span class="cs2-trend__tip-res" data-tip-result hidden></span>`;

  return {
    locale,
    chartId,
    available: true,
    windowSize,
    metricKey: metricCfg.key,
    accent: metricCfg.accent,
    payload,
    html: `
      ${headerHtml}
      ${kpisHtml}
      <div class="cs2-trend__stage" data-trend-stage>
        <div class="cs2-trend__svg-wrap dir-ltr">
          ${svgMarkup}
        </div>
        <div class="cs2-trend__tooltip" data-trend-tooltip role="status" aria-live="polite" style="--tc-tip-accent:${esc(metricCfg.accent)}">
          <div class="cs2-trend__tip-main">
            <span class="cs2-trend__tip-dot" aria-hidden="true"></span>
            <strong class="cs2-trend__tip-title" data-tip-title>${esc(initialTip?.title || '')}</strong>
            ${tipResultHtml}
            <span class="cs2-trend__tip-val num" data-tip-value>${esc(initialTip?.value || '—')}</span>
          </div>
          <div class="cs2-trend__tip-meta num" data-tip-meta>${esc(initialTip?.meta || '')}</div>
        </div>
      </div>
      <footer class="cs2-trend__foot">
        <div class="cs2-trend__legend">${legendItems.join('')}</div>
        <p class="cs2-trend__hint">${esc(noteText)}</p>
      </footer>`,
  };
}

/**
 * Renders the full bilingual interactive SVG Trend Chart widget as an HTML string.
 */
export function renderTrendChartHtml(input, options = {}) {
  const compact = Boolean(options?.compact);
  const extraClass = String(options?.className || '').trim();
  const title = String(options?.title || copyText(
    options?.locale === 'fa' ? 'fa' : (options?.locale === 'en' ? 'en' : getLocale()),
    'trendChart.title',
    TREND_COPY[options?.locale === 'fa' ? 'fa' : (options?.locale === 'en' ? 'en' : getLocale())].title
  ));

  const rendered = renderInnerChartMarkup(input, options);

  return `
    <section
      class="cs2-trend${compact ? ' cs2-trend--compact' : ''}${!rendered.available ? ' cs2-trend--empty' : ''}${extraClass ? ` ${esc(extraClass)}` : ''}"
      data-trend-root="1"
      data-trend-available="${rendered.available ? '1' : '0'}"
      data-trend-window-active="${rendered.windowSize}"
      data-trend-metric-active="${esc(rendered.metricKey)}"
      data-trend-chart-id="${esc(rendered.chartId)}"
      data-trend-payload="${esc(JSON.stringify(rendered.payload))}"
      dir="${rendered.locale === 'fa' ? 'rtl' : 'ltr'}"
      style="--tc-accent:${esc(rendered.accent)}"
      aria-label="${esc(title)}"
    >
      ${rendered.html}
    </section>`;
}

/**
 * Attaches hover, tap, keyboard, window/metric switcher, and tooltip handlers
 * to any rendered [data-trend-root] element. Safe against missing DOM in SSR.
 */
export function bindTrendChartInteractions(rootEl, callbacks = {}) {
  const noop = {
    destroy: () => {},
    selectIndex: () => {},
    setWindow: () => {},
    setMetric: () => {},
  };
  if (!rootEl || typeof rootEl.querySelector !== 'function') return noop;

  const root = rootEl.matches?.('[data-trend-root]')
    ? rootEl
    : rootEl.querySelector('[data-trend-root]');
  if (!root) return noop;

  let payload = null;
  try {
    payload = JSON.parse(root.getAttribute('data-trend-payload') || 'null');
  } catch {
    payload = null;
  }

  const crosshair = root.querySelector('[data-trend-crosshair]');
  const tipTitle = root.querySelector('[data-tip-title]');
  const tipValue = root.querySelector('[data-tip-value]');
  const tipResult = root.querySelector('[data-tip-result]');
  const tipMeta = root.querySelector('[data-tip-meta]');
  const pointEls = Array.from(root.querySelectorAll('[data-trend-index]'));

  let activeIndex = Number.isInteger(payload?.initialIndex) ? payload.initialIndex : null;
  let hoveredIndex = null;

  const applyActiveIndex = (idx) => {
    if (!Number.isInteger(idx) || !payload?.points?.[idx]) return;
    const rec = payload.points[idx];
    for (const el of pointEls) {
      const pIdx = Number(el.getAttribute('data-trend-index'));
      const isMatch = pIdx === idx;
      el.classList.toggle('is-active', isMatch);
      el.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      const halo = el.querySelector('.cs2-trend__dot-halo');
      const dot = el.querySelector('.cs2-trend__dot');
      if (halo) halo.setAttribute('r', isMatch ? '6.5' : '4.5');
      if (dot) dot.setAttribute('r', isMatch ? '4.5' : '3.5');
      if (isMatch && crosshair) {
        const px = el.getAttribute('data-point-x');
        if (px) {
          crosshair.setAttribute('x1', px);
          crosshair.setAttribute('x2', px);
        } else {
          const hit = el.querySelector('circle');
          const cx = hit?.getAttribute('cx');
          if (cx) {
            crosshair.setAttribute('x1', cx);
            crosshair.setAttribute('x2', cx);
          }
        }
      }
    }

    if (tipTitle) tipTitle.textContent = rec.title || '';
    if (tipValue) tipValue.textContent = rec.value || '—';
    if (tipMeta) tipMeta.textContent = rec.meta || '';
    if (tipResult) {
      if (rec.resultLabel) {
        tipResult.hidden = false;
        tipResult.textContent = rec.resultLabel;
        tipResult.className = `cs2-trend__tip-res is-${String(rec.result || '').toLowerCase()}`;
      } else {
        tipResult.hidden = true;
        tipResult.textContent = '';
        tipResult.className = 'cs2-trend__tip-res';
      }
    }
  };

  const selectIndex = (idx, notify = true) => {
    if (!Number.isInteger(idx) || !payload?.points?.[idx]) return;
    activeIndex = idx;
    applyActiveIndex(activeIndex);
    if (notify && typeof callbacks.onPointSelect === 'function') {
      callbacks.onPointSelect(payload.points[idx], idx);
    }
  };

  const onPointerOver = (ev) => {
    if (ev.pointerType === 'touch') return;
    const target = ev.target?.closest?.('[data-trend-index]');
    if (!target || !root.contains(target)) return;
    const idx = Number(target.getAttribute('data-trend-index'));
    if (!Number.isInteger(idx)) return;
    hoveredIndex = idx;
    applyActiveIndex(hoveredIndex);
  };

  const onPointerLeave = () => {
    hoveredIndex = null;
    if (activeIndex !== null) applyActiveIndex(activeIndex);
  };

  const onClick = (ev) => {
    const winBtn = ev.target?.closest?.('[data-trend-window]');
    if (winBtn && root.contains(winBtn)) {
      const nextWin = normalizeWindowSize(winBtn.getAttribute('data-trend-window'));
      if (typeof callbacks.onWindowChange === 'function') {
        callbacks.onWindowChange(nextWin);
      }
      return;
    }

    const metricBtn = ev.target?.closest?.('[data-trend-metric]');
    if (metricBtn && root.contains(metricBtn)) {
      const nextMetric = String(metricBtn.getAttribute('data-trend-metric') || '').trim();
      if (nextMetric && typeof callbacks.onMetricChange === 'function') {
        callbacks.onMetricChange(nextMetric);
      }
      return;
    }

    const ptEl = ev.target?.closest?.('[data-trend-index]');
    if (ptEl && root.contains(ptEl)) {
      const idx = Number(ptEl.getAttribute('data-trend-index'));
      if (Number.isInteger(idx)) selectIndex(idx, true);
    }
  };

  const onFocusIn = (ev) => {
    const ptEl = ev.target?.closest?.('[data-trend-index]');
    if (!ptEl || !root.contains(ptEl)) return;
    const idx = Number(ptEl.getAttribute('data-trend-index'));
    if (Number.isInteger(idx)) selectIndex(idx, false);
  };

  const onKeyDown = (ev) => {
    const total = payload?.points?.length || 0;
    if (total === 0) return;
    const target = ev.target?.closest?.('[data-trend-index]');
    if (!target || !root.contains(target)) return;
    const cur = Number(target.getAttribute('data-trend-index'));
    if (!Number.isInteger(cur)) return;

    let nextIdx = null;
    if (ev.key === 'ArrowRight') nextIdx = Math.min(total - 1, cur + 1);
    else if (ev.key === 'ArrowLeft') nextIdx = Math.max(0, cur - 1);
    else if (ev.key === 'Home') nextIdx = 0;
    else if (ev.key === 'End') nextIdx = total - 1;
    else if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      selectIndex(cur, true);
      return;
    }

    if (nextIdx !== null && nextIdx !== cur) {
      ev.preventDefault();
      selectIndex(nextIdx, false);
      const nextEl = pointEls.find((el) => Number(el.getAttribute('data-trend-index')) === nextIdx);
      nextEl?.focus?.();
    }
  };

  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointerleave', onPointerLeave);
  root.addEventListener('click', onClick);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('keydown', onKeyDown);

  if (activeIndex !== null) applyActiveIndex(activeIndex);

  return {
    destroy: () => {
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointerleave', onPointerLeave);
      root.removeEventListener('click', onClick);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('keydown', onKeyDown);
    },
    selectIndex,
    setWindow: (nextWin) => {
      if (typeof callbacks.onWindowChange === 'function') {
        callbacks.onWindowChange(normalizeWindowSize(nextWin));
      }
    },
    setMetric: (nextMetric) => {
      if (typeof callbacks.onMetricChange === 'function') {
        callbacks.onMetricChange(String(nextMetric || ''));
      }
    },
  };
}

/**
 * High-level mount helper that renders and wires interactive 5/10/20 window
 * and multi-metric switching directly inside a container element.
 */
export function mountTrendChart(container, input, options = {}) {
  if (!container) {
    return {
      destroy: () => {},
      update: () => {},
      setWindow: () => {},
      setMetric: () => {},
      selectIndex: () => {},
      getState: () => ({ windowSize: DEFAULT_TREND_WINDOW, metricKey: '' }),
    };
  }

  let currentInput = input;
  let currentOptions = {
    ...options,
    windowSize: normalizeWindowSize(options?.windowSize),
  };
  let binding = { destroy: () => {}, selectIndex: () => {} };

  const render = () => {
    binding.destroy();
    container.innerHTML = renderTrendChartHtml(currentInput, currentOptions);
    binding = bindTrendChartInteractions(container, {
      onWindowChange: (nextWin) => {
        currentOptions = { ...currentOptions, windowSize: nextWin, activeIndex: null };
        render();
        if (typeof options?.onWindowChange === 'function') {
          options.onWindowChange(nextWin);
        }
      },
      onMetricChange: (nextMetric) => {
        currentOptions = { ...currentOptions, activeMetric: nextMetric, activeIndex: null };
        render();
        if (typeof options?.onMetricChange === 'function') {
          options.onMetricChange(nextMetric);
        }
      },
      onPointSelect: options?.onPointSelect,
    });
  };

  render();

  return {
    destroy: () => binding.destroy(),
    update: (nextInput, nextOpts = {}) => {
      if (nextInput !== undefined) currentInput = nextInput;
      currentOptions = { ...currentOptions, ...nextOpts };
      if (nextOpts.windowSize !== undefined) {
        currentOptions.windowSize = normalizeWindowSize(nextOpts.windowSize);
      }
      render();
    },
    setWindow: (nextWin) => {
      currentOptions = { ...currentOptions, windowSize: normalizeWindowSize(nextWin), activeIndex: null };
      render();
    },
    setMetric: (nextMetric) => {
      currentOptions = { ...currentOptions, activeMetric: String(nextMetric || ''), activeIndex: null };
      render();
    },
    selectIndex: (idx) => binding.selectIndex(idx),
    getState: () => ({
      windowSize: currentOptions.windowSize,
      metricKey: currentOptions.activeMetric || currentOptions.metricKey || '',
    }),
  };
}
