/* MatchMind CS2 — Share Card JPEG Export Engine (v5.0 Phase 7)
 * Built on the proven Canvas2D pattern (scale=2, outerPad=14, CORS-safe images, bilingual RTL/LTR).
 * Three strictly isolated templates:
 *   1. Personal Match Result Card        (workspace: 'personal')
 *   2. Personal Season / Last-10 Card    (workspace: 'personal')
 *   3. 5v5 Club Comparison Card          (workspace: 'club_lobby', preserves #B4F71E / #E52131)
 *
 * Security & privacy invariants:
 * - Zero localStorage/sessionStorage access, zero secrets, zero window.alert/confirm/open.
 * - Personal cards never carry 5v5 club team colors, names, or terminology.
 * - Missing metrics stay null and render explicitly as '—' (never fabricated as 0).
 */
import { fmtDigits, getLocale, t, toast, toPersianDigits } from '../core/ui.js';
import { formatMapLabel, getMapThumbnailUrl, normalizeMapSlug } from '../core/maps-meta.js';

export const SHARE_CARD_SCALE = 2;
export const SHARE_CARD_OUTER_PAD = 14;
export const SHARE_CARD_JPEG_QUALITY = 0.94;
export const SHARE_CARD_BASE_WIDTH = 760;

// Strictly scoped to the isolated 5v5 club comparison template (/lobby only).
export const CLUB_COMPARISON_COLORS = Object.freeze({
  bahare: '#B4F71E',
  fartang: '#E52131',
});

const PERSONAL_PALETTE = Object.freeze({
  outerBg: '#0B0E11',
  cardBg: '#11161B',
  surface: '#161D25',
  surfaceAlt: '#1B242E',
  border: 'rgba(148, 163, 184, 0.24)',
  borderStrong: 'rgba(56, 189, 248, 0.42)',
  accent: '#38BDF8',
  accentSoft: 'rgba(56, 189, 248, 0.14)',
  win: '#34D399',
  winSoft: 'rgba(52, 211, 153, 0.15)',
  loss: '#F87171',
  lossSoft: 'rgba(248, 113, 113, 0.15)',
  tie: '#FBBF24',
  tieSoft: 'rgba(251, 191, 36, 0.15)',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#94A3B8',
  footer: '#64748B',
});

const CLUB_PALETTE = Object.freeze({
  outerBg: '#0B0E11',
  cardBg: '#11161B',
  surface: '#171F27',
  surfaceAlt: '#1E2732',
  border: 'rgba(212, 175, 55, 0.34)',
  borderStrong: 'rgba(243, 206, 116, 0.52)',
  accent: '#F3CE74',
  accentSoft: 'rgba(212, 175, 55, 0.14)',
  textPrimary: '#F8FAFC',
  textSecondary: '#CBD5E1',
  textMuted: '#9AA8B8',
  footer: '#64748B',
});

function finiteOrNull(val, min = -Infinity, max = Infinity) {
  if (val === null || val === undefined || val === '' || typeof val === 'boolean') return null;
  const n = Number(val);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

function normalizeLocale(locale) {
  if (locale === 'fa' || locale === 'en') return locale;
  return getLocale() === 'fa' ? 'fa' : 'en';
}

function locStr(key, vars, fallback, locale) {
  const translated = t(key, vars, '');
  if (translated && translated !== key && !String(translated).startsWith(`${key}.`)) {
    return translated;
  }
  return locale === 'fa' ? fallback.fa : fallback.en;
}

function locDigits(val, locale) {
  const raw = String(val ?? '');
  return locale === 'fa' ? toPersianDigits(fmtDigits(raw)) : raw;
}

function fmtNumOrDash(val, decimals, locale, suffix = '') {
  const n = finiteOrNull(val);
  if (n === null) return '—';
  const raw = decimals > 0 ? n.toFixed(decimals) : String(Math.round(n));
  const formatted = `${raw}${suffix}`;
  return locale === 'fa' ? toPersianDigits(formatted.replace('%', '٪')) : formatted;
}

function fmtDateShort(rawDate, locale) {
  const s = String(rawDate || '').trim();
  if (!s) return '—';
  const iso = s.slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    return locale === 'fa' ? toPersianDigits(iso) : iso;
  }
  const d = new Date(s);
  if (!Number.isFinite(d.getTime())) return s;
  const ymd = d.toISOString().slice(0, 10);
  return locale === 'fa' ? toPersianDigits(ymd) : ymd;
}

function safeIsoToday(nowInput) {
  const d = nowInput instanceof Date ? nowInput : new Date();
  return Number.isFinite(d.getTime()) ? d.toISOString().slice(0, 10) : '2025-01-01';
}

function sanitizeFileSegment(str, fallback = 'card') {
  const cleaned = String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return cleaned || fallback;
}

export function isSafeImageSrc(src) {
  const raw = String(src || '').trim();
  if (!raw) return false;
  if (raw.startsWith('/') && !raw.startsWith('//')) return true;
  if (/^data:image\/(png|jpe?g|webp|gif|avif);base64,/i.test(raw)) return true;
  if (/^https?:\/\//i.test(raw)) return true;
  return false;
}

export function loadCanvasImageSafe(url, { timeoutMs = 4500, createImage = null } = {}) {
  return new Promise((resolve) => {
    const raw = String(url || '').trim();
    if (!isSafeImageSrc(raw)) {
      resolve(null);
      return;
    }
    const ImgCtor = createImage
      ? createImage
      : typeof Image === 'function'
        ? () => new Image()
        : null;
    if (!ImgCtor) {
      resolve(null);
      return;
    }
    const img = ImgCtor();
    const isExternal =
      /^https?:\/\//i.test(raw) &&
      (typeof window === 'undefined' || !raw.startsWith(window.location?.origin || ''));
    if (isExternal) img.crossOrigin = 'anonymous';
    let settled = false;
    const timer = setTimeout(() => done(null), timeoutMs);
    function done(val) {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(val);
    }
    img.onload = () => done((img.naturalWidth || img.width || 0) > 0 ? img : null);
    img.onerror = () => done(null);
    try {
      img.src = /^https?:\/\//i.test(raw) || /^data:image\//i.test(raw) ? raw : encodeURI(raw);
    } catch {
      done(null);
    }
  });
}

function drawRoundedRectPath(ctx, x, y, w, h, r) {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function drawImageFit(ctx, img, x, y, w, h, mode = 'cover') {
  const iw = img.naturalWidth || img.width || 1;
  const ih = img.naturalHeight || img.height || 1;
  if (mode === 'contain') {
    const s = Math.min(w / iw, h / ih);
    const dw = iw * s;
    const dh = ih * s;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
    return;
  }
  const imgRatio = iw / ih;
  const boxRatio = w / h;
  let sx = 0;
  let sy = 0;
  let sw = iw;
  let sh = ih;
  if (imgRatio > boxRatio) {
    sw = ih * boxRatio;
    sx = (iw - sw) / 2;
  } else if (imgRatio < boxRatio) {
    sh = iw / boxRatio;
    sy = (ih - sh) / 2;
  }
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h);
}

function fitTextToWidth(ctx, text, maxWidth) {
  const str = String(text || '');
  if (!maxWidth || maxWidth <= 8 || typeof ctx.measureText !== 'function') return str;
  if (ctx.measureText(str).width <= maxWidth) return str;
  const ellipsis = '…';
  let lo = 0;
  let hi = str.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(str.slice(0, mid) + ellipsis).width <= maxWidth) lo = mid;
    else hi = mid - 1;
  }
  return lo > 0 ? str.slice(0, lo) + ellipsis : ellipsis;
}

function resolveResultStyle(result, locale) {
  const r = String(result || '').toUpperCase();
  if (r === 'W') {
    return {
      code: 'W',
      label: locStr('shareCard.resultWin', {}, { fa: 'برد', en: 'WIN' }, locale),
      fg: PERSONAL_PALETTE.win,
      bg: PERSONAL_PALETTE.winSoft,
    };
  }
  if (r === 'L') {
    return {
      code: 'L',
      label: locStr('shareCard.resultLoss', {}, { fa: 'باخت', en: 'LOSS' }, locale),
      fg: PERSONAL_PALETTE.loss,
      bg: PERSONAL_PALETTE.lossSoft,
    };
  }
  if (r === 'T' || r === 'D') {
    return {
      code: 'T',
      label: locStr('shareCard.resultTie', {}, { fa: 'تساوی', en: 'TIE' }, locale),
      fg: PERSONAL_PALETTE.tie,
      bg: PERSONAL_PALETTE.tieSoft,
    };
  }
  return {
    code: null,
    label: locStr('shareCard.resultUnknown', {}, { fa: 'ثبت‌شده', en: 'RECORDED' }, locale),
    fg: PERSONAL_PALETTE.textSecondary,
    bg: PERSONAL_PALETTE.surfaceAlt,
  };
}

function resolveSourceLabel(match, locale) {
  const raw = String(match?.sourceProvider || match?.provider || match?.mode || '').trim().toLowerCase();
  if (!raw) return '';
  const labels = {
    faceit: 'FACEIT',
    esea: 'ESEA',
    premier: 'Premier',
    competitive: locale === 'fa' ? 'رقابتی' : 'Competitive',
    wingman: 'Wingman',
    renown: 'Renown',
    gamersclub: 'Gamers Club',
    esportal: 'Esportal',
    steam: 'Steam',
    demo: locale === 'fa' ? 'دمو کامل' : 'Demo Archive',
  };
  return labels[raw] || '';
}

function resolveBestFlashDisplay(metrics, match, locale) {
  const best =
    metrics?.flashMetrics?.best_flash_throw ||
    match?.flashMetrics?.best_flash_throw ||
    match?.utility?.best_flash_throw ||
    null;
  if (!best || typeof best !== 'object') {
    return { value: '—', sub: '' };
  }
  const dur = finiteOrNull(best.enemy_blind_duration_sec, 0, 120);
  if (dur === null) return { value: '—', sub: '' };
  const enemies = finiteOrNull(best.enemies_blinded, 0, 5);
  const value = locale === 'fa' ? `${toPersianDigits(dur.toFixed(1))} ث` : `${dur.toFixed(1)}s`;
  const parts = [];
  if (enemies !== null) {
    parts.push(
      locale === 'fa'
        ? `${toPersianDigits(String(Math.round(enemies)))} حریف`
        : `${Math.round(enemies)} blinded`
    );
  }
  if (best.round_number != null && Number.isFinite(Number(best.round_number))) {
    parts.push(
      locale === 'fa'
        ? `R${toPersianDigits(String(Math.round(Number(best.round_number))))}`
        : `R${Math.round(Number(best.round_number))}`
    );
  }
  return { value, sub: parts.join(' · ') };
}

/**
 * Pure builder: Personal Match Result Share Card (strictly isolated from 5v5 club).
 */
export function buildMatchShareCardData(match = {}, metrics = null, options = {}) {
  const locale = normalizeLocale(options.locale);
  const isRtl = locale === 'fa';
  const st = match?.stats && typeof match.stats === 'object' ? match.stats : {};
  const mapSlug = normalizeMapSlug(match?.mapName || '', { fallback: 'unknown' });
  const mapLabel = match?.mapName ? formatMapLabel(match.mapName) : '—';
  const mapThumbUrl = mapSlug !== 'unknown' ? getMapThumbnailUrl(match?.mapName || mapSlug) : '';

  const s1 = finiteOrNull(match?.team1Score, 0, 200);
  const s2 = finiteOrNull(match?.team2Score, 0, 200);
  const scoreText = s1 !== null && s2 !== null ? locDigits(`${Math.round(s1)}:${Math.round(s2)}`, locale) : '—';
  const resStyle = resolveResultStyle(match?.result, locale);

  const matchRatingVal = finiteOrNull(
    metrics?.matchRating?.overall ??
      match?.matchRating?.overall ??
      match?.match_rating?.overall ??
      match?.matchRating,
    0,
    5
  );
  const adrVal = finiteOrNull(metrics?.adr ?? st.adr, 0.01, 500);
  const killsVal = finiteOrNull(metrics?.kills ?? st.kills, 0, 200);
  const deathsVal = finiteOrNull(metrics?.deaths ?? st.deaths, 0, 200);
  const assistsVal = finiteOrNull(metrics?.assists ?? st.assists, 0, 200);
  const hasKda = killsVal !== null || deathsVal !== null;
  const kdVal =
    finiteOrNull(metrics?.kd, 0, 99) ??
    (hasKda
      ? deathsVal && deathsVal > 0
        ? Math.round(((killsVal ?? 0) / deathsVal) * 100) / 100
        : killsVal ?? null
      : null);
  const hsVal = finiteOrNull(metrics?.hs ?? st.hs, 0, 100);
  const aimVal = finiteOrNull(
    metrics?.aimMechanics?.aim_rating ?? match?.aimMechanics?.aim_rating,
    0,
    100
  );
  const bestFlash = resolveBestFlashDisplay(metrics, match, locale);

  const kdaText = hasKda
    ? locDigits(`${Math.round(killsVal ?? 0)}/${Math.round(deathsVal ?? 0)}/${Math.round(assistsVal ?? 0)}`, locale)
    : '—';
  const kdSub = kdVal !== null ? `K/D ${locDigits(kdVal.toFixed(2), locale)}` : '';

  const dateIso = safeIsoToday(options.now);
  const matchDateLabel = fmtDateShort(match?.date || match?.createdAt || '', locale);
  const sourceLabel = resolveSourceLabel(match, locale);
  const playerName = String(options.playerName || match?.playerName || '').trim();

  const tiles = [
    {
      key: 'matchRating',
      label: locStr('shareCard.metricMatchRating', {}, { fa: 'رتبهٔ MatchMind', en: 'MatchMind Rating' }, locale),
      value: fmtNumOrDash(matchRatingVal, 2, locale),
      sub: matchRatingVal !== null ? locStr('shareCard.scaleFive', {}, { fa: 'از ۵.۰', en: 'of 5.0' }, locale) : '',
      tone: matchRatingVal !== null && matchRatingVal >= 1.1 ? 'good' : matchRatingVal !== null && matchRatingVal < 0.9 ? 'warn' : 'accent',
    },
    {
      key: 'adr',
      label: 'ADR',
      value: fmtNumOrDash(adrVal, 1, locale),
      sub: adrVal !== null ? locStr('shareCard.perRound', {}, { fa: 'میانگین دمیج راند', en: 'Avg dmg / round' }, locale) : '',
      tone: adrVal !== null && adrVal >= 85 ? 'good' : 'neutral',
    },
    {
      key: 'kda',
      label: 'K / D / A',
      value: kdaText,
      sub: kdSub,
      tone: kdVal !== null && kdVal >= 1.15 ? 'good' : kdVal !== null && kdVal < 0.85 ? 'warn' : 'neutral',
    },
    {
      key: 'hs',
      label: 'HS%',
      value: fmtNumOrDash(hsVal, 0, locale, '%'),
      sub: hsVal !== null ? locStr('shareCard.headshotRate', {}, { fa: 'درصد هدشات', en: 'Headshot rate' }, locale) : '',
      tone: 'neutral',
    },
    {
      key: 'aimRating',
      label: locStr('shareCard.metricAimRating', {}, { fa: 'امتیاز ایم', en: 'Aim Rating' }, locale),
      value: fmtNumOrDash(aimVal, 1, locale),
      sub: aimVal !== null ? locStr('shareCard.scaleHundred', {}, { fa: 'از ۱۰۰', en: 'of 100' }, locale) : '',
      tone: aimVal !== null && aimVal >= 65 ? 'good' : 'neutral',
    },
    {
      key: 'bestFlash',
      label: locStr('shareCard.metricBestFlash', {}, { fa: 'بهترین فلش', en: 'Best Flash' }, locale),
      value: bestFlash.value,
      sub: bestFlash.sub,
      tone: bestFlash.value !== '—' ? 'accent' : 'neutral',
    },
  ];

  const fileDate = sanitizeFileSegment(String(match?.date || dateIso).slice(0, 10), dateIso);
  return {
    kind: 'match',
    workspace: 'personal',
    locale,
    isRtl,
    dateStamp: dateIso,
    kicker: locStr('shareCard.matchKicker', {}, { fa: 'گزارش نتیجهٔ مسابقه', en: 'MATCH RESULT CARD' }, locale),
    title: mapLabel,
    subtitle: [matchDateLabel, sourceLabel, playerName].filter(Boolean).join(' · '),
    scoreText,
    result: resStyle.code,
    resultLabel: resStyle.label,
    resultFg: resStyle.fg,
    resultBg: resStyle.bg,
    mapSlug,
    mapThumbUrl: isSafeImageSrc(mapThumbUrl) ? mapThumbUrl : '',
    tiles,
    rawMetrics: {
      matchRating: matchRatingVal,
      adr: adrVal,
      kd: kdVal,
      hsPct: hsVal,
      aimRating: aimVal,
      bestFlashSec: bestFlash.value === '—' ? null : finiteOrNull(metrics?.flashMetrics?.best_flash_throw?.enemy_blind_duration_sec ?? match?.flashMetrics?.best_flash_throw?.enemy_blind_duration_sec),
    },
    footerLeft: `MatchMind CS2 · ${dateIso}`,
    footerRight: locStr('shareCard.personalFooterTag', {}, { fa: 'تحلیل فردی', en: 'Personal Analytics' }, locale),
    filename: `matchmind-match-${sanitizeFileSegment(mapSlug, 'map')}-${fileDate}-${locale}.jpg`,
  };
}

function avgOf(values) {
  const valid = values.filter((v) => v !== null && Number.isFinite(v));
  if (!valid.length) return null;
  return valid.reduce((a, b) => a + b, 0) / valid.length;
}

/**
 * Pure builder: Personal Season / Last-N Matches Summary Card (strictly isolated from 5v5 club).
 */
export function buildSeasonShareCardData(matches = [], options = {}) {
  const locale = normalizeLocale(options.locale);
  const isRtl = locale === 'fa';
  const list = Array.isArray(matches) ? matches : [];
  const requestedWindow = Math.max(1, Math.min(50, Number(options.windowSize) || 10));
  const sorted = list
    .slice()
    .sort((a, b) => String(b?.date || b?.createdAt || '').localeCompare(String(a?.date || a?.createdAt || '')));
  const slice = sorted.slice(0, requestedWindow);
  const count = slice.length;

  let wins = 0;
  let losses = 0;
  let ties = 0;
  let totalKills = 0;
  let totalDeaths = 0;
  const adrVals = [];
  const hsVals = [];
  const ratingVals = [];
  const aimVals = [];
  const kdVals = [];

  const trendById = new Map();
  if (Array.isArray(options.trendSeries)) {
    for (const row of options.trendSeries) {
      if (row?.id) trendById.set(String(row.id), row);
    }
  }

  for (const m of slice) {
    const r = String(m?.result || '').toUpperCase();
    if (r === 'W') wins += 1;
    else if (r === 'L') losses += 1;
    else if (r === 'T' || r === 'D') ties += 1;

    const st = m?.stats && typeof m.stats === 'object' ? m.stats : {};
    const srv = m?.id ? trendById.get(String(m.id)) : null;
    const k = finiteOrNull(st.kills, 0, 200);
    const d = finiteOrNull(st.deaths, 0, 200);
    if (k !== null) totalKills += k;
    if (d !== null) totalDeaths += d;
    if (k !== null && d !== null) {
      kdVals.push(d > 0 ? k / d : k);
    } else {
      const srvKd = finiteOrNull(srv?.kd, 0, 50);
      if (srvKd !== null) kdVals.push(srvKd);
    }
    const adr = finiteOrNull(st.adr, 0.01, 500) ?? finiteOrNull(srv?.adr, 0.01, 500);
    if (adr !== null) adrVals.push(adr);
    const hs = finiteOrNull(st.hs, 0, 100) ?? finiteOrNull(srv?.hs, 0, 100);
    if (hs !== null) hsVals.push(hs);
    const mr = finiteOrNull(
      srv?.matchRating ?? m?.matchRating?.overall ?? m?.match_rating?.overall ?? m?.matchRating,
      0,
      5
    );
    if (mr !== null) ratingVals.push(mr);
    const aim = finiteOrNull(srv?.aimRating ?? m?.aimMechanics?.aim_rating, 0, 100);
    if (aim !== null) aimVals.push(aim);
  }

  const decided = wins + losses + ties;
  const winRate = decided > 0 ? Math.round((wins / decided) * 1000) / 10 : null;
  const avgAdr = avgOf(adrVals);
  const avgHs = avgOf(hsVals);
  const avgMatchRating = avgOf(ratingVals);
  const avgAim = avgOf(aimVals);
  const avgKd =
    totalDeaths > 0
      ? Math.round((totalKills / totalDeaths) * 100) / 100
      : kdVals.length
        ? Math.round(avgOf(kdVals) * 100) / 100
        : null;

  // Pick sparkline series chronologically (oldest -> newest) using real data only
  const chrono = slice.slice().reverse();
  const buildSeries = (getter) =>
    chrono.map((m) => {
      const srv = m?.id ? trendById.get(String(m.id)) : null;
      return getter(m, srv);
    });
  const mrSeries = buildSeries((m, srv) =>
    finiteOrNull(srv?.matchRating ?? m?.matchRating?.overall ?? m?.match_rating?.overall ?? m?.matchRating, 0, 5)
  );
  const adrSeries = buildSeries((m, srv) =>
    finiteOrNull(m?.stats?.adr, 0.01, 500) ?? finiteOrNull(srv?.adr, 0.01, 500)
  );
  const kdSeries = buildSeries((m, srv) => {
    const k = finiteOrNull(m?.stats?.kills, 0, 200);
    const d = finiteOrNull(m?.stats?.deaths, 0, 200);
    if (k !== null && d !== null) return d > 0 ? Math.round((k / d) * 100) / 100 : k;
    return finiteOrNull(srv?.kd, 0, 50);
  });

  let sparkline = { label: '', values: [], decimals: 1 };
  if (mrSeries.filter((v) => v !== null).length >= 2) {
    sparkline = { label: locStr('shareCard.metricMatchRating', {}, { fa: 'رتبهٔ MatchMind', en: 'MatchMind Rating' }, locale), values: mrSeries, decimals: 2 };
  } else if (adrSeries.filter((v) => v !== null).length >= 2) {
    sparkline = { label: 'ADR', values: adrSeries, decimals: 1 };
  } else if (kdSeries.filter((v) => v !== null).length >= 2) {
    sparkline = { label: 'K/D', values: kdSeries, decimals: 2 };
  }

  // Compute strongest & weakest metric honestly vs baseline reference
  const candidates = [];
  if (winRate !== null && decided >= 2) {
    candidates.push({
      label: locStr('shareCard.metricWinRate', {}, { fa: 'نرخ برد', en: 'Win Rate' }, locale),
      valueText: fmtNumOrDash(winRate, 0, locale, '%'),
      score: (winRate - 50) / 12,
    });
  }
  if (avgMatchRating !== null) {
    candidates.push({
      label: locStr('shareCard.metricMatchRating', {}, { fa: 'رتبهٔ MatchMind', en: 'MatchMind Rating' }, locale),
      valueText: fmtNumOrDash(avgMatchRating, 2, locale),
      score: (avgMatchRating - 1.0) / 0.15,
    });
  }
  if (avgAdr !== null) {
    candidates.push({
      label: 'ADR',
      valueText: fmtNumOrDash(avgAdr, 1, locale),
      score: (avgAdr - 75) / 15,
    });
  }
  if (avgKd !== null) {
    candidates.push({
      label: 'K/D',
      valueText: fmtNumOrDash(avgKd, 2, locale),
      score: (avgKd - 1.0) / 0.18,
    });
  }
  if (avgHs !== null) {
    candidates.push({
      label: 'HS%',
      valueText: fmtNumOrDash(avgHs, 0, locale, '%'),
      score: (avgHs - 45) / 10,
    });
  }
  if (avgAim !== null) {
    candidates.push({
      label: locStr('shareCard.metricAimRating', {}, { fa: 'امتیاز ایم', en: 'Aim Rating' }, locale),
      valueText: fmtNumOrDash(avgAim, 1, locale),
      score: (avgAim - 55) / 15,
    });
  }

  let strongest = null;
  let weakest = null;
  if (candidates.length >= 2) {
    const ordered = candidates.slice().sort((a, b) => b.score - a.score);
    strongest = { label: ordered[0].label, valueText: ordered[0].valueText };
    weakest = { label: ordered[ordered.length - 1].label, valueText: ordered[ordered.length - 1].valueText };
  } else if (candidates.length === 1) {
    strongest = { label: candidates[0].label, valueText: candidates[0].valueText };
  }

  const bestMapLabel = options.bestMap?.label ? String(options.bestMap.label) : '';
  const bestMapThumb = options.bestMap?.thumb && isSafeImageSrc(options.bestMap.thumb) ? options.bestMap.thumb : '';
  const recordText = decided > 0 ? locDigits(`${wins}-${losses}${ties > 0 ? `-${ties}` : ''}`, locale) : '—';
  const dateIso = safeIsoToday(options.now);
  const playerName = String(options.playerName || '').trim();
  const titleText =
    options.windowLabel ||
    locStr(
      'shareCard.seasonTitle',
      { count: locDigits(count || requestedWindow, locale) },
      { fa: `خلاصهٔ ${locDigits(count || requestedWindow, 'fa')} بازی اخیر`, en: `Last ${count || requestedWindow} Matches Summary` },
      locale
    );

  const tiles = [
    {
      key: 'winRate',
      label: locStr('shareCard.metricWinRate', {}, { fa: 'نرخ برد', en: 'Win Rate' }, locale),
      value: fmtNumOrDash(winRate, 0, locale, '%'),
      sub: recordText !== '—' ? recordText : '',
      tone: winRate !== null && winRate >= 55 ? 'good' : winRate !== null && winRate < 45 ? 'warn' : 'neutral',
    },
    {
      key: 'avgRating',
      label: locStr('shareCard.metricMatchRating', {}, { fa: 'رتبهٔ MatchMind', en: 'MatchMind Rating' }, locale),
      value: fmtNumOrDash(avgMatchRating, 2, locale),
      sub: '',
      tone: avgMatchRating !== null && avgMatchRating >= 1.1 ? 'good' : 'accent',
    },
    {
      key: 'avgAdr',
      label: 'ADR',
      value: fmtNumOrDash(avgAdr, 1, locale),
      sub: '',
      tone: avgAdr !== null && avgAdr >= 85 ? 'good' : 'neutral',
    },
    {
      key: 'avgKd',
      label: 'K/D',
      value: fmtNumOrDash(avgKd, 2, locale),
      sub: '',
      tone: avgKd !== null && avgKd >= 1.15 ? 'good' : avgKd !== null && avgKd < 0.9 ? 'warn' : 'neutral',
    },
    {
      key: 'avgHs',
      label: 'HS%',
      value: fmtNumOrDash(avgHs, 0, locale, '%'),
      sub: '',
      tone: 'neutral',
    },
    {
      key: 'avgAim',
      label: locStr('shareCard.metricAimRating', {}, { fa: 'امتیاز ایم', en: 'Aim Rating' }, locale),
      value: fmtNumOrDash(avgAim, 1, locale),
      sub: '',
      tone: avgAim !== null && avgAim >= 65 ? 'good' : 'neutral',
    },
  ];

  return {
    kind: 'season',
    workspace: 'personal',
    locale,
    isRtl,
    dateStamp: dateIso,
    kicker: locStr('shareCard.seasonKicker', {}, { fa: 'کارت عملکرد فصلی', en: 'SEASON PERFORMANCE CARD' }, locale),
    title: titleText,
    subtitle: [playerName, bestMapLabel ? `${locStr('shareCard.topMap', {}, { fa: 'بهترین مپ', en: 'Top Map' }, locale)}: ${bestMapLabel}` : '']
      .filter(Boolean)
      .join(' · '),
    recordText,
    matchCount: count,
    mapThumbUrl: bestMapThumb,
    tiles,
    sparkline,
    strongest,
    weakest,
    rawMetrics: {
      winRate,
      avgAdr,
      avgKd,
      avgHs,
      avgMatchRating,
      avgAim,
    },
    footerLeft: `MatchMind CS2 · ${dateIso}`,
    footerRight: locStr('shareCard.personalFooterTag', {}, { fa: 'تحلیل فردی', en: 'Personal Analytics' }, locale),
    filename: `matchmind-season-last${count || requestedWindow}-${dateIso}-${locale}.jpg`,
  };
}

/**
 * Pure builder: Isolated 5v5 Club Comparison Card (/lobby only).
 * Preserves fixed team colors: Bahare (#B4F71E) and Fartang (#E52131).
 */
export function buildClubComparisonCardData(clubMatch = {}, options = {}) {
  const locale = normalizeLocale(options.locale);
  const isRtl = locale === 'fa';
  const dateIso = safeIsoToday(options.now);
  const mapSlug = normalizeMapSlug(clubMatch?.mapName || '', { fallback: 'unknown' });
  const mapLabel = clubMatch?.mapName ? formatMapLabel(clubMatch.mapName) : '—';
  const mapThumbUrl = mapSlug !== 'unknown' ? getMapThumbnailUrl(clubMatch?.mapName || mapSlug) : '';

  const teamAName = String(clubMatch?.teamAName || (locale === 'fa' ? 'بهاره' : 'Bahare')).trim();
  const teamBName = String(clubMatch?.teamBName || (locale === 'fa' ? 'فرتنگ' : 'Fartang')).trim();
  const scoreA = finiteOrNull(clubMatch?.teamAScore, 0, 200);
  const scoreB = finiteOrNull(clubMatch?.teamBScore, 0, 200);
  const comparisonRows = Array.isArray(clubMatch?.comparisonRows)
    ? clubMatch.comparisonRows
        .filter((r) => r && r.label)
        .slice(0, 5)
        .map((r) => ({
          label: String(r.label),
          valueA: finiteOrNull(r.valueA),
          valueB: finiteOrNull(r.valueB),
          textA: r.valueA === null || r.valueA === undefined ? '—' : locDigits(String(r.valueA), locale),
          textB: r.valueB === null || r.valueB === undefined ? '—' : locDigits(String(r.valueB), locale),
        }))
    : [];

  return {
    kind: 'club_comparison',
    workspace: 'club_lobby',
    locale,
    isRtl,
    dateStamp: dateIso,
    kicker: locStr('shareCard.clubKicker', {}, { fa: 'مقایسهٔ مسابقه کلاب ۵v۵', en: '5V5 CLUB COMPARISON' }, locale),
    title: mapLabel,
    subtitle: [fmtDateShort(clubMatch?.date || dateIso, locale), String(clubMatch?.seriesLabel || '').trim()]
      .filter(Boolean)
      .join(' · '),
    teamA: { name: teamAName, score: scoreA, scoreText: scoreA !== null ? locDigits(Math.round(scoreA), locale) : '—', color: CLUB_COMPARISON_COLORS.bahare },
    teamB: { name: teamBName, score: scoreB, scoreText: scoreB !== null ? locDigits(Math.round(scoreB), locale) : '—', color: CLUB_COMPARISON_COLORS.fartang },
    mvpName: String(clubMatch?.mvpName || '').trim(),
    mapThumbUrl: isSafeImageSrc(mapThumbUrl) ? mapThumbUrl : '',
    comparisonRows,
    footerLeft: `MatchMind CS2 · ${dateIso}`,
    footerRight: locStr('shareCard.clubFooterTag', {}, { fa: 'کلاب ۵v۵', en: '5v5 Club' }, locale),
    filename: `matchmind-club-5v5-${sanitizeFileSegment(mapSlug, 'map')}-${dateIso}-${locale}.jpg`,
  };
}

function getCardDimensions(cardData) {
  const outerPad = SHARE_CARD_OUTER_PAD;
  const cardW = SHARE_CARD_BASE_WIDTH;
  let cardH = 440;
  if (cardData.kind === 'season') {
    cardH = 510;
  } else if (cardData.kind === 'club_comparison') {
    const extraRows = Math.max(0, (cardData.comparisonRows?.length || 0) * 44);
    cardH = 264 + extraRows + (cardData.mvpName ? 34 : 0);
  }
  return {
    outerPad,
    cardW,
    cardH,
    canvasW: cardW + outerPad * 2,
    canvasH: cardH + outerPad * 2,
    scale: SHARE_CARD_SCALE,
  };
}

function resolveTileAccent(tone, palette) {
  if (tone === 'good') return '#34D399';
  if (tone === 'warn') return '#F87171';
  if (tone === 'accent') return palette.accent;
  return palette.textPrimary;
}

function drawSparklinePanel(ctx, sparkline, x, y, w, h, palette, fontFamily, monoFamily, isRtl, locale) {
  drawRoundedRectPath(ctx, x, y, w, h, 10);
  ctx.fillStyle = palette.surface;
  ctx.fill();
  ctx.lineWidth = 1;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  const vals = Array.isArray(sparkline?.values) ? sparkline.values : [];
  const points = [];
  vals.forEach((v, idx) => {
    if (v !== null && Number.isFinite(v)) points.push({ idx, val: v });
  });

  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = palette.textSecondary;
  ctx.font = `600 12px ${fontFamily}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  const heading = sparkline?.label
    ? `${locStr('shareCard.trendLabel', {}, { fa: 'روند اخیر', en: 'Recent Trend' }, locale)} · ${sparkline.label}`
    : locStr('shareCard.trendLabel', {}, { fa: 'روند اخیر', en: 'Recent Trend' }, locale);
  ctx.fillText(heading, isRtl ? x + w - 16 : x + 16, y + 20);

  if (points.length < 2) {
    ctx.fillStyle = palette.textMuted;
    ctx.font = `500 12px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.fillText(
      locStr('shareCard.trendInsufficient', {}, { fa: 'دادهٔ کافی برای نمودار روند ثبت نشده', en: 'Not enough matches for trend curve' }, locale),
      x + w / 2,
      y + h / 2 + 8
    );
    return;
  }

  const plotX = x + 22;
  const plotY = y + 40;
  const plotW = w - 44;
  const plotH = h - 56;
  const minV = Math.min(...points.map((p) => p.val));
  const maxV = Math.max(...points.map((p) => p.val));
  const span = Math.max(0.05, maxV - minV);
  const maxIdx = Math.max(1, vals.length - 1);

  const coords = points.map((p) => ({
    px: plotX + (p.idx / maxIdx) * plotW,
    py: plotY + plotH - ((p.val - minV) / span) * (plotH - 8) - 4,
    val: p.val,
  }));

  // Subtle horizontal guide lines
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(plotX, plotY + plotH);
  ctx.lineTo(plotX + plotW, plotY + plotH);
  ctx.stroke();

  // Area fill
  ctx.beginPath();
  ctx.moveTo(coords[0].px, plotY + plotH);
  coords.forEach((c) => ctx.lineTo(c.px, c.py));
  ctx.lineTo(coords[coords.length - 1].px, plotY + plotH);
  ctx.closePath();
  ctx.fillStyle = palette.accentSoft;
  ctx.fill();

  // Curve stroke
  ctx.beginPath();
  coords.forEach((c, i) => {
    if (i === 0) ctx.moveTo(c.px, c.py);
    else ctx.lineTo(c.px, c.py);
  });
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = palette.accent;
  ctx.stroke();

  // Dots
  for (const c of coords) {
    ctx.beginPath();
    ctx.arc(c.px, c.py, 3.5, 0, Math.PI * 2);
    ctx.fillStyle = palette.accent;
    ctx.fill();
  }

  // Min/Max annotations (LTR numbers)
  const dec = Number(sparkline?.decimals ?? 1);
  ctx.direction = 'ltr';
  ctx.fillStyle = palette.textMuted;
  ctx.font = `600 11px ${monoFamily}`;
  ctx.textAlign = isRtl ? 'left' : 'right';
  const last = coords[coords.length - 1];
  const minTxt = fmtNumOrDash(minV, dec, locale);
  const maxTxt = fmtNumOrDash(maxV, dec, locale);
  const lastTxt = fmtNumOrDash(last.val, dec, locale);
  ctx.fillText(`${minTxt} – ${maxTxt} · Last ${lastTxt}`, isRtl ? x + 16 : x + w - 16, y + 20);
}

/**
 * Pure Canvas2D renderer (accepts mock canvas/context for Node contract tests).
 */
export function renderShareCardToCanvas(cardData, options = {}) {
  const dims = getCardDimensions(cardData);
  const { outerPad, cardW, cardH, canvasW, canvasH, scale } = dims;
  const isClub = cardData.kind === 'club_comparison' && cardData.workspace === 'club_lobby';
  const palette = isClub ? CLUB_PALETTE : PERSONAL_PALETTE;
  const isRtl = Boolean(cardData.isRtl);
  const locale = cardData.locale === 'fa' ? 'fa' : 'en';

  const canvas =
    options.canvas ||
    (typeof options.createCanvas === 'function'
      ? options.createCanvas()
      : typeof document !== 'undefined'
        ? document.createElement('canvas')
        : null);
  if (!canvas) throw new Error('Canvas unavailable');

  canvas.width = Math.round(canvasW * scale);
  canvas.height = Math.round(canvasH * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const fontFamily =
    options.fontFamily ||
    (typeof document !== 'undefined' && typeof getComputedStyle === 'function'
      ? getComputedStyle(document.body).fontFamily
      : '') ||
    'Vazirmatn, system-ui, sans-serif';
  const monoFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
  const mapImg = options.images?.mapThumb || null;

  ctx.scale(scale, scale);
  ctx.textBaseline = 'middle';

  // Outer tight obsidian margin (14px)
  ctx.fillStyle = palette.outerBg;
  ctx.fillRect(0, 0, canvasW, canvasH);

  // Main rounded card container
  const cardX = outerPad;
  const cardY = outerPad;
  drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 14);
  ctx.fillStyle = palette.cardBg;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = palette.border;
  ctx.stroke();

  const innerX = cardX + 22;
  const innerW = cardW - 44;

  // Header band (optional subtle CORS-safe map backdrop)
  const headH = isClub ? 142 : 128;
  ctx.save();
  drawRoundedRectPath(ctx, cardX + 1, cardY + 1, cardW - 2, headH, 13);
  ctx.clip();
  ctx.fillStyle = palette.surface;
  ctx.fillRect(cardX, cardY, cardW, headH);
  if (mapImg) {
    ctx.globalAlpha = 0.24;
    drawImageFit(ctx, mapImg, cardX, cardY, cardW, headH, 'cover');
    ctx.globalAlpha = 1;
  }
  const scrim = ctx.createLinearGradient(cardX, cardY, cardX, cardY + headH);
  scrim.addColorStop(0, 'rgba(11, 14, 17, 0.56)');
  scrim.addColorStop(1, 'rgba(17, 22, 27, 0.96)');
  ctx.fillStyle = scrim;
  ctx.fillRect(cardX, cardY, cardW, headH);
  ctx.restore();

  // Subtle divider line under header
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cardX, cardY + headH);
  ctx.lineTo(cardX + cardW, cardY + headH);
  ctx.stroke();

  if (cardData.kind === 'match') {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.accent;
    ctx.font = `700 12px ${fontFamily}`;
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillText(cardData.kicker, isRtl ? innerX + innerW : innerX, cardY + 30);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `800 32px ${fontFamily}`;
    const fittedTitle = fitTextToWidth(ctx, cardData.title, innerW - 240);
    ctx.fillText(fittedTitle, isRtl ? innerX + innerW : innerX, cardY + 66);

    if (cardData.subtitle) {
      ctx.fillStyle = palette.textMuted;
      ctx.font = `500 13px ${fontFamily}`;
      const fittedSub = fitTextToWidth(ctx, cardData.subtitle, innerW - 240);
      ctx.fillText(fittedSub, isRtl ? innerX + innerW : innerX, cardY + 100);
    }

    // Score & Result badge opposite side
    const scoreX = isRtl ? innerX : innerX + innerW;
    ctx.direction = 'ltr';
    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `800 36px ${monoFamily}`;
    ctx.fillText(cardData.scoreText, scoreX, cardY + 56);

    const badgeW = 92;
    const badgeH = 26;
    const badgeX = isRtl ? innerX : innerX + innerW - badgeW;
    const badgeY = cardY + 84;
    drawRoundedRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 6);
    ctx.fillStyle = cardData.resultBg;
    ctx.fill();
    ctx.strokeStyle = cardData.resultFg;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.fillStyle = cardData.resultFg;
    ctx.font = `700 12px ${fontFamily}`;
    ctx.fillText(cardData.resultLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

    // 3x2 Metrics grid
    const gridY = cardY + headH + 22;
    const gap = 14;
    const cols = 3;
    const tileW = (innerW - gap * (cols - 1)) / cols;
    const tileH = 104;
    cardData.tiles.forEach((tile, idx) => {
      const col = idx % cols;
      const visualCol = isRtl ? cols - 1 - col : col;
      const row = Math.floor(idx / cols);
      const tx = innerX + visualCol * (tileW + gap);
      const ty = gridY + row * (tileH + gap);

      drawRoundedRectPath(ctx, tx, ty, tileW, tileH, 10);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = tile.tone === 'accent' ? palette.borderStrong : palette.border;
      ctx.stroke();

      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillStyle = palette.textMuted;
      ctx.font = `600 12px ${fontFamily}`;
      ctx.fillText(tile.label, isRtl ? tx + tileW - 14 : tx + 14, ty + 24);

      ctx.direction = isRtl && /[^\d:.\/%٪A-Za-z—\s-]/.test(tile.value) ? 'rtl' : 'ltr';
      ctx.fillStyle = resolveTileAccent(tile.tone, palette);
      ctx.font = `800 26px ${monoFamily}`;
      ctx.fillText(tile.value, isRtl ? tx + tileW - 14 : tx + 14, ty + 58);

      if (tile.sub) {
        ctx.direction = isRtl ? 'rtl' : 'ltr';
        ctx.fillStyle = palette.textSecondary;
        ctx.font = `500 11.5px ${fontFamily}`;
        ctx.fillText(fitTextToWidth(ctx, tile.sub, tileW - 28), isRtl ? tx + tileW - 14 : tx + 14, ty + 84);
      }
    });
  } else if (cardData.kind === 'season') {
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.accent;
    ctx.font = `700 12px ${fontFamily}`;
    ctx.textAlign = isRtl ? 'right' : 'left';
    ctx.fillText(cardData.kicker, isRtl ? innerX + innerW : innerX, cardY + 30);

    ctx.fillStyle = palette.textPrimary;
    ctx.font = `800 28px ${fontFamily}`;
    ctx.fillText(fitTextToWidth(ctx, cardData.title, innerW - 190), isRtl ? innerX + innerW : innerX, cardY + 66);

    if (cardData.subtitle) {
      ctx.fillStyle = palette.textMuted;
      ctx.font = `500 13px ${fontFamily}`;
      ctx.fillText(fitTextToWidth(ctx, cardData.subtitle, innerW - 190), isRtl ? innerX + innerW : innerX, cardY + 100);
    }

    // W-L record badge
    const recX = isRtl ? innerX : innerX + innerW;
    ctx.direction = 'ltr';
    ctx.textAlign = isRtl ? 'left' : 'right';
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `800 32px ${monoFamily}`;
    ctx.fillText(cardData.recordText, recX, cardY + 60);
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.textMuted;
    ctx.font = `600 11px ${fontFamily}`;
    ctx.fillText(locStr('shareCard.recordLabel', {}, { fa: 'رکورد برد/باخت', en: 'W-L RECORD' }, locale), recX, cardY + 92);

    // 6-column summary strip
    const stripY = cardY + headH + 18;
    const gap = 10;
    const tileW = (innerW - gap * 5) / 6;
    const tileH = 82;
    cardData.tiles.forEach((tile, idx) => {
      const visualIdx = isRtl ? 5 - idx : idx;
      const tx = innerX + visualIdx * (tileW + gap);
      drawRoundedRectPath(ctx, tx, stripY, tileW, tileH, 9);
      ctx.fillStyle = palette.surface;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = palette.border;
      ctx.stroke();

      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.textMuted;
      ctx.font = `600 10.5px ${fontFamily}`;
      ctx.fillText(fitTextToWidth(ctx, tile.label, tileW - 10), tx + tileW / 2, stripY + 24);

      ctx.direction = 'ltr';
      ctx.fillStyle = resolveTileAccent(tile.tone, palette);
      ctx.font = `800 20px ${monoFamily}`;
      ctx.fillText(tile.value, tx + tileW / 2, stripY + 56);
    });

    // Sparkline chart panel
    const sparkY = stripY + tileH + 16;
    const sparkH = 140;
    drawSparklinePanel(ctx, cardData.sparkline, innerX, sparkY, innerW, sparkH, palette, fontFamily, monoFamily, isRtl, locale);

    // Strongest & Weakest row
    const swY = sparkY + sparkH + 16;
    const swW = (innerW - 14) / 2;
    const swH = 62;
    const boxes = [
      {
        title: locStr('shareCard.strongestLabel', {}, { fa: 'نقطهٔ قوت', en: 'Strongest Metric' }, locale),
        item: cardData.strongest,
        color: '#34D399',
        bg: PERSONAL_PALETTE.winSoft,
      },
      {
        title: locStr('shareCard.weakestLabel', {}, { fa: 'نیاز به تقویت', en: 'Focus Area' }, locale),
        item: cardData.weakest,
        color: '#FBBF24',
        bg: PERSONAL_PALETTE.tieSoft,
      },
    ];
    boxes.forEach((box, idx) => {
      const visualIdx = isRtl ? 1 - idx : idx;
      const bx = innerX + visualIdx * (swW + 14);
      drawRoundedRectPath(ctx, bx, swY, swW, swH, 9);
      ctx.fillStyle = box.bg;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
      ctx.stroke();

      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = isRtl ? 'right' : 'left';
      ctx.fillStyle = box.color;
      ctx.font = `700 11px ${fontFamily}`;
      ctx.fillText(box.title, isRtl ? bx + swW - 14 : bx + 14, swY + 21);

      ctx.fillStyle = palette.textPrimary;
      ctx.font = `700 15px ${fontFamily}`;
      const valLine = box.item ? `${box.item.label} · ${box.item.valueText}` : '—';
      ctx.fillText(fitTextToWidth(ctx, valLine, swW - 28), isRtl ? bx + swW - 14 : bx + 14, swY + 44);
    });
  } else if (isClub) {
    // Strictly isolated 5v5 club comparison card with fixed #B4F71E / #E52131 colors
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = palette.accent;
    ctx.font = `700 12px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${cardData.kicker} · ${cardData.title}`, cardX + cardW / 2, cardY + 28);

    const aX = innerX + 20;
    const bX = innerX + innerW - 20;
    ctx.textAlign = 'left';
    ctx.fillStyle = cardData.teamA.color;
    ctx.font = `800 26px ${fontFamily}`;
    ctx.fillText(fitTextToWidth(ctx, cardData.teamA.name, 220), aX, cardY + 76);

    ctx.textAlign = 'right';
    ctx.fillStyle = cardData.teamB.color;
    ctx.fillText(fitTextToWidth(ctx, cardData.teamB.name, 220), bX, cardY + 76);

    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.fillStyle = palette.textPrimary;
    ctx.font = `800 40px ${monoFamily}`;
    ctx.fillText(`${cardData.teamA.scoreText} : ${cardData.teamB.scoreText}`, cardX + cardW / 2, cardY + 78);

    if (cardData.subtitle) {
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.fillStyle = palette.textMuted;
      ctx.font = `500 12px ${fontFamily}`;
      ctx.fillText(cardData.subtitle, cardX + cardW / 2, cardY + 116);
    }

    let curY = cardY + headH + 20;
    for (const row of cardData.comparisonRows || []) {
      ctx.direction = 'ltr';
      ctx.textAlign = 'left';
      ctx.fillStyle = cardData.teamA.color;
      ctx.font = `700 14px ${monoFamily}`;
      ctx.fillText(row.textA, innerX, curY + 10);

      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.textSecondary;
      ctx.font = `600 12.5px ${fontFamily}`;
      ctx.fillText(row.label, cardX + cardW / 2, curY + 10);

      ctx.direction = 'ltr';
      ctx.textAlign = 'right';
      ctx.fillStyle = cardData.teamB.color;
      ctx.font = `700 14px ${monoFamily}`;
      ctx.fillText(row.textB, innerX + innerW, curY + 10);

      const barY = curY + 24;
      const total = Math.max(0.001, (row.valueA ?? 0) + (row.valueB ?? 0));
      const hasBoth = row.valueA !== null && row.valueB !== null && total > 0;
      const fracA = hasBoth ? Math.max(0.08, Math.min(0.92, row.valueA / total)) : 0.5;
      drawRoundedRectPath(ctx, innerX, barY, innerW, 8, 4);
      ctx.fillStyle = palette.surfaceAlt;
      ctx.fill();
      if (hasBoth) {
        const wA = innerW * fracA;
        drawRoundedRectPath(ctx, innerX, barY, wA - 1, 8, 4);
        ctx.fillStyle = cardData.teamA.color;
        ctx.fill();
        drawRoundedRectPath(ctx, innerX + wA + 1, barY, innerW - wA - 1, 8, 4);
        ctx.fillStyle = cardData.teamB.color;
        ctx.fill();
      }
      curY += 44;
    }

    if (cardData.mvpName) {
      ctx.direction = isRtl ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.fillStyle = palette.accent;
      ctx.font = `700 13px ${fontFamily}`;
      ctx.fillText(`MVP · ${cardData.mvpName}`, cardX + cardW / 2, curY + 12);
    }
  }

  // Footer strip
  const footY = cardY + cardH - 22;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(innerX, footY - 16);
  ctx.lineTo(innerX + innerW, footY - 16);
  ctx.stroke();

  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = palette.footer;
  ctx.font = `500 11px ${fontFamily}`;
  ctx.textAlign = isRtl ? 'right' : 'left';
  ctx.fillText(cardData.footerLeft, isRtl ? innerX + innerW : innerX, footY);

  ctx.textAlign = isRtl ? 'left' : 'right';
  ctx.fillText(cardData.footerRight, isRtl ? innerX : innerX + innerW, footY);

  return {
    canvas,
    width: canvas.width,
    height: canvas.height,
    logicalWidth: canvasW,
    logicalHeight: canvasH,
    scale,
    outerPad,
  };
}

/**
 * Triggers a 1-click JPEG download for any prepared cardData object.
 * Fails cleanly (CORS-safe, try/catch) with bilingual toast feedback.
 */
export async function exportShareCardJpeg(cardData, options = {}) {
  const locale = cardData?.locale === 'fa' ? 'fa' : 'en';
  if (!cardData || typeof document === 'undefined') {
    toast(locStr('shareCard.exportUnavailable', {}, { fa: 'امکان ساخت خروجی JPEG وجود ندارد.', en: 'JPEG export is unavailable in this environment.' }, locale), 'info');
    return { ok: false, error: 'unavailable' };
  }

  if (document.fonts && typeof document.fonts.ready?.then === 'function') {
    await document.fonts.ready.catch(() => {});
  }

  const images = {};
  if (cardData.mapThumbUrl) {
    images.mapThumb = await loadCanvasImageSafe(cardData.mapThumbUrl, {
      createImage: options.createImage || null,
    });
  }

  try {
    const rendered = renderShareCardToCanvas(cardData, {
      images,
      fontFamily: options.fontFamily,
      canvas: options.canvas,
      createCanvas: options.createCanvas,
    });
    const dataUrl = rendered.canvas.toDataURL('image/jpeg', SHARE_CARD_JPEG_QUALITY);
    if (!options.skipDownload) {
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = cardData.filename || `matchmind-card-${cardData.dateStamp}.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
    }
    if (!options.silentToast) {
      toast(
        locStr('shareCard.exportSuccess', {}, { fa: 'کارت JPEG با موفقیت دانلود شد.', en: 'Share card JPEG downloaded.' }, locale),
        'ok'
      );
    }
    return { ok: true, dataUrl, filename: cardData.filename, width: rendered.width, height: rendered.height };
  } catch (err) {
    if (!options.silentToast) {
      toast(
        locStr(
          'shareCard.exportError',
          {},
          {
            fa: 'امکان ساخت خروجی JPEG به دلیل محدودیت امنیتی مرورگر نبود.',
            en: 'Could not export JPEG due to browser security rules.',
          },
          locale
        ),
        'danger'
      );
    }
    return { ok: false, error: String(err?.message || 'export_failed') };
  }
}

export async function exportMatchShareCardJpeg(match, metrics = null, options = {}) {
  const cardData = buildMatchShareCardData(match, metrics, options);
  return exportShareCardJpeg(cardData, options);
}

export async function exportSeasonShareCardJpeg(matches = [], options = {}) {
  const cardData = buildSeasonShareCardData(matches, options);
  return exportShareCardJpeg(cardData, options);
}

export async function exportClubComparisonCardJpeg(clubMatch = {}, options = {}) {
  const cardData = buildClubComparisonCardData(clubMatch, options);
  return exportShareCardJpeg(cardData, options);
}
