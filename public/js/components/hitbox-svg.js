/* CS2 Coach Interactive Human Hitbox SVG Component (v4.0)
 * Bilingual (FA RTL / EN LTR), null-safe, keyboard & touch accessible.
 * Accepts canonical v4 hitgroup_breakdown, compact aim_mechanics.hitgroups,
 * or legacy hitgroupDamagePct objects without external chart dependencies.
 */
import { esc, getLocale, t, toPersianDigits } from '../core/ui.js';

export const HITBOX_ZONES = Object.freeze(['head', 'chest', 'stomach', 'arms', 'legs']);

const HITBOX_COPY = Object.freeze({
  en: {
    title: 'Hitbox Distribution',
    subtitle: 'Ballistic shot placement across enemy body zones',
    ariaLabel: 'Interactive CS2 operator hitbox breakdown',
    unavailableTitle: 'Hitgroup breakdown unavailable',
    unavailableDesc: 'Shot placement by body zone is not recorded in this demo and will appear for newly parsed matches.',
    hits: 'hits',
    hitSingular: 'hit',
    damage: 'dmg',
    damageOnlyBadge: 'Damage distribution only',
    selectHint: 'Hover or tap a body zone to inspect exact hits and damage.',
    otherNote: 'Non-body / splash hits excluded from silhouette:',
    zones: {
      head: 'Head',
      chest: 'Chest',
      stomach: 'Stomach',
      arms: 'Arms',
      legs: 'Legs',
    },
    zoneShort: {
      head: 'Head',
      chest: 'Chest',
      stomach: 'Stomach',
      arms: 'Arms',
      legs: 'Legs',
    },
  },
  fa: {
    title: 'توزیع محل اصابت (Hitbox)',
    subtitle: 'پراکندگی گلوله‌های اصابت‌کرده روی اندام‌های دشمن',
    ariaLabel: 'نمای تعاملی درصد اصابت گلوله روی بدن دشمن',
    unavailableTitle: 'دادهٔ تفکیک محل اصابت ثبت نشده است',
    unavailableDesc: 'جزئیات اصابت روی اندام‌ها در این دمو موجود نیست و برای دموهای جدید به‌صورت خودکار محاسبه می‌شود.',
    hits: 'ضربه',
    hitSingular: 'ضربه',
    damage: 'دمیج',
    damageOnlyBadge: 'فقط بر اساس سهم دمیج',
    selectHint: 'برای مشاهدهٔ تعداد ضربه و دمیج دقیق، روی هر بخش بدن یا ردیف کلیک یا هاور کنید.',
    otherNote: 'اصابت‌های غیربالستیک / انفجاری خارج از بدن:',
    zones: {
      head: 'سر (Head)',
      chest: 'سینه (Chest)',
      stomach: 'شکم (Stomach)',
      arms: 'دست‌ها (Arms)',
      legs: 'پاها (Legs)',
    },
    zoneShort: {
      head: 'سر',
      chest: 'سینه',
      stomach: 'شکم',
      arms: 'دست‌ها',
      legs: 'پاها',
    },
  },
});

const HEAT_STOPS = Object.freeze([
  // 0%: neutral obsidian slate (distinct from active heat)
  {
    fill: '#18222e',
    activeFill: '#233142',
    stroke: '#304154',
    activeStroke: '#94a3b8',
    bar: '#475569',
    text: '#94a3b8',
    tier: 'none',
  },
  // Low (>0% .. <15%): cool CT cyan-slate
  {
    fill: '#183f57',
    activeFill: '#1e5373',
    stroke: '#38bdf8',
    activeStroke: '#7dd3fc',
    bar: '#38bdf8',
    text: '#bae6fd',
    tier: 'low',
  },
  // Moderate (15% .. <28%): tactical acid lime
  {
    fill: '#3a5718',
    activeFill: '#4d731f',
    stroke: '#a3e635',
    activeStroke: '#d9f99d',
    bar: '#c8f36b',
    text: '#ecfccb',
    tier: 'moderate',
  },
  // High (28% .. <42%): warm combat amber
  {
    fill: '#78410c',
    activeFill: '#9a5410',
    stroke: '#f59e0b',
    activeStroke: '#fcd34d',
    bar: '#f59e0b',
    text: '#fef3c7',
    tier: 'high',
  },
  // Peak (>=42% or strong dominant zone): crimson heat focus
  {
    fill: '#88202c',
    activeFill: '#ae2938',
    stroke: '#ff6269',
    activeStroke: '#fda4af',
    bar: '#ff6269',
    text: '#ffe4e6',
    tier: 'peak',
  },
]);

function copyText(locale, key, fallback) {
  const safeLocale = locale === 'fa' ? 'fa' : 'en';
  if (getLocale() === safeLocale) {
    const resolved = t(key, {}, '');
    if (resolved && resolved !== key) return resolved;
  }
  return fallback;
}

function formatInt(value, locale) {
  const n = Math.round(Number(value) || 0);
  const formatted = n.toLocaleString('en-US');
  return locale === 'fa' ? toPersianDigits(formatted) : formatted;
}

function formatPct(value, locale, decimals = 1) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  const clamped = Math.max(0, Math.min(100, n));
  const rounded = Number(clamped.toFixed(decimals));
  const raw = decimals > 0 && rounded % 1 !== 0 ? rounded.toFixed(decimals) : String(Math.round(rounded));
  return locale === 'fa' ? `${toPersianDigits(raw)}٪` : `${raw}%`;
}

function toFiniteNonNeg(val) {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

function round1(val) {
  return Math.round(val * 10) / 10;
}

/**
 * Calibrated heatmap palette for a hitbox percentage [0..100].
 */
export function getHitboxZoneHeatColor(pct, { active = false, count = null } = {}) {
  const numPct = Number(pct);
  const hasHits = count === null ? Number.isFinite(numPct) && numPct > 0 : Number(count) > 0 || (Number.isFinite(numPct) && numPct > 0);
  let idx = 0;
  if (hasHits && Number.isFinite(numPct)) {
    if (numPct >= 42) idx = 4;
    else if (numPct >= 28) idx = 3;
    else if (numPct >= 15) idx = 2;
    else idx = 1;
  }
  const stop = HEAT_STOPS[idx];
  return {
    fill: active ? stop.activeFill : stop.fill,
    stroke: active ? stop.activeStroke : stop.stroke,
    bar: stop.bar,
    text: stop.text,
    tier: stop.tier,
    intensity: hasHits ? Math.max(0.15, Math.min(1, (Number.isFinite(numPct) ? numPct : 0) / 55)) : 0,
  };
}

/**
 * Normalizes any supported hitgroup shape into a canonical 5-zone model.
 * Strictly returns { available: false } for null, unavailable, or 0-sample inputs.
 */
export function normalizeHitboxInput(input) {
  const emptyZones = HITBOX_ZONES.reduce((acc, z) => {
    acc[z] = { key: z, count: 0, damage: 0, pct: 0, heat: getHitboxZoneHeatColor(0, { count: 0 }) };
    return acc;
  }, {});

  if (!input || typeof input !== 'object') {
    return {
      available: false,
      damageOnly: false,
      hasDamageData: false,
      totalHits: 0,
      totalDamage: 0,
      otherCount: 0,
      otherDamage: 0,
      topZone: null,
      zones: emptyZones,
    };
  }

  // Unwrap wrapper objects (player object, tactical_metrics, aim_mechanics)
  let raw = input;
  if (raw.hitgroup_breakdown && typeof raw.hitgroup_breakdown === 'object') {
    raw = raw.hitgroup_breakdown;
  } else if (raw.tactical_metrics?.hitgroup_breakdown && typeof raw.tactical_metrics.hitgroup_breakdown === 'object') {
    raw = raw.tactical_metrics.hitgroup_breakdown;
  } else if (raw.aim_mechanics?.hitgroups && typeof raw.aim_mechanics.hitgroups === 'object') {
    raw = raw.aim_mechanics.hitgroups;
  } else if (raw.hitgroups && typeof raw.hitgroups === 'object') {
    raw = raw.hitgroups;
  }

  if (String(raw.status || '').toLowerCase() === 'unavailable') {
    return {
      available: false,
      damageOnly: false,
      hasDamageData: false,
      totalHits: 0,
      totalDamage: 0,
      otherCount: 0,
      otherDamage: 0,
      topZone: null,
      zones: emptyZones,
    };
  }

  // Legacy hitgroupDamagePct shape: { head, chest, stomach, limb } (percentages only, no hit counts)
  const looksLikeLegacyDmgPct =
    raw.counts == null &&
    raw.total_hits == null &&
    raw.hits_total == null &&
    (raw.limb != null || (raw.head != null && raw.arms == null && raw.legs == null));

  if (looksLikeLegacyDmgPct) {
    const headP = toFiniteNonNeg(raw.head);
    const chestP = toFiniteNonNeg(raw.chest);
    const stomachP = toFiniteNonNeg(raw.stomach);
    const limbP = toFiniteNonNeg(raw.limb);
    const legHalf = round1(limbP / 2);
    const armHalf = round1(Math.max(0, limbP - legHalf));
    const totalP = headP + chestP + stomachP + limbP;
    if (totalP <= 0) {
      return {
        available: false,
        damageOnly: false,
        hasDamageData: false,
        totalHits: 0,
        totalDamage: 0,
        otherCount: 0,
        otherDamage: 0,
        topZone: null,
        zones: emptyZones,
      };
    }
    const pctMap = {
      head: round1((headP / totalP) * 100),
      chest: round1((chestP / totalP) * 100),
      stomach: round1((stomachP / totalP) * 100),
      arms: round1((armHalf / totalP) * 100),
      legs: round1((legHalf / totalP) * 100),
    };
    const zones = {};
    let topZone = null;
    let topVal = -1;
    for (const z of HITBOX_ZONES) {
      const pct = pctMap[z];
      zones[z] = {
        key: z,
        count: null,
        damage: null,
        pct,
        heat: getHitboxZoneHeatColor(pct, { count: pct > 0 ? 1 : 0 }),
      };
      if (pct > topVal) {
        topVal = pct;
        topZone = z;
      }
    }
    return {
      available: true,
      damageOnly: true,
      hasDamageData: false,
      totalHits: null,
      totalDamage: null,
      otherCount: 0,
      otherDamage: 0,
      topZone,
      zones,
    };
  }

  const countSrc = raw.counts && typeof raw.counts === 'object' ? raw.counts : raw;
  const dmgSrc = raw.damage_by_hitgroup && typeof raw.damage_by_hitgroup === 'object' ? raw.damage_by_hitgroup : null;
  const pctSrc = raw.pct_by_hitgroup && typeof raw.pct_by_hitgroup === 'object' ? raw.pct_by_hitgroup : null;

  const counts = {
    head: Math.round(toFiniteNonNeg(countSrc.head)),
    chest: Math.round(toFiniteNonNeg(countSrc.chest)),
    stomach: Math.round(toFiniteNonNeg(countSrc.stomach)),
    arms: Math.round(toFiniteNonNeg(countSrc.arms)),
    legs: Math.round(toFiniteNonNeg(countSrc.legs)),
  };
  const otherCount = Math.round(toFiniteNonNeg(countSrc.other));
  const bodyHitsSum = counts.head + counts.chest + counts.stomach + counts.arms + counts.legs;
  const explicitTotal = Math.round(toFiniteNonNeg(raw.total_hits ?? raw.hits_total));
  const totalHits = Math.max(explicitTotal, bodyHitsSum + otherCount);

  if (bodyHitsSum <= 0 && totalHits <= 0) {
    return {
      available: false,
      damageOnly: false,
      hasDamageData: false,
      totalHits: 0,
      totalDamage: 0,
      otherCount: 0,
      otherDamage: 0,
      topZone: null,
      zones: emptyZones,
    };
  }

  const damages = {
    head: dmgSrc ? Math.round(toFiniteNonNeg(dmgSrc.head)) : null,
    chest: dmgSrc ? Math.round(toFiniteNonNeg(dmgSrc.chest)) : null,
    stomach: dmgSrc ? Math.round(toFiniteNonNeg(dmgSrc.stomach)) : null,
    arms: dmgSrc ? Math.round(toFiniteNonNeg(dmgSrc.arms)) : null,
    legs: dmgSrc ? Math.round(toFiniteNonNeg(dmgSrc.legs)) : null,
  };
  const otherDamage = dmgSrc ? Math.round(toFiniteNonNeg(dmgSrc.other)) : 0;
  const hasDamageData = Boolean(
    dmgSrc && ['head', 'chest', 'stomach', 'arms', 'legs', 'other'].some((k) => {
      const v = dmgSrc[k];
      return v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
    })
  );
  const totalDamage = hasDamageData
    ? damages.head + damages.chest + damages.stomach + damages.arms + damages.legs + otherDamage
    : null;

  const pctDenom = bodyHitsSum > 0 ? bodyHitsSum : Math.max(1, totalHits);
  const zones = {};
  let topZone = null;
  let topCount = -1;

  for (const z of HITBOX_ZONES) {
    const c = counts[z];
    const explicitPct = pctSrc && Number.isFinite(Number(pctSrc[z])) ? Number(pctSrc[z]) : null;
    const pct = bodyHitsSum > 0
      ? round1((c / pctDenom) * 100)
      : (explicitPct !== null ? round1(Math.max(0, explicitPct)) : 0);
    zones[z] = {
      key: z,
      count: c,
      damage: damages[z],
      pct,
      heat: getHitboxZoneHeatColor(pct, { count: c }),
    };
    if (c > topCount || (c === topCount && pct > (zones[topZone]?.pct ?? -1))) {
      topCount = c;
      topZone = z;
    }
  }

  return {
    available: true,
    damageOnly: false,
    hasDamageData,
    totalHits,
    totalDamage,
    otherCount,
    otherDamage,
    topZone: topCount > 0 ? topZone : null,
    zones,
  };
}

function getZoneLabel(zoneKey, locale, { short = false } = {}) {
  const dict = HITBOX_COPY[locale === 'fa' ? 'fa' : 'en'];
  const i18nKey = short ? `hitbox.zoneShort.${zoneKey}` : `hitbox.zone.${zoneKey}`;
  const fallback = (short ? dict.zoneShort[zoneKey] : dict.zones[zoneKey]) || zoneKey;
  return copyText(locale, i18nKey, fallback);
}

function formatTooltipStats(zone, normalized, locale) {
  const dict = HITBOX_COPY[locale === 'fa' ? 'fa' : 'en'];
  const pctText = formatPct(zone.pct, locale, 1);
  if (normalized.damageOnly || zone.count === null) {
    return `${pctText}`;
  }
  const hitLabel = zone.count === 1
    ? copyText(locale, 'hitbox.hitSingular', dict.hitSingular)
    : copyText(locale, 'hitbox.hits', dict.hits);
  const countText = `${formatInt(zone.count, locale)} ${hitLabel}`;
  if (normalized.hasDamageData && zone.damage !== null) {
    const dmgText = `${formatInt(zone.damage, locale)} ${copyText(locale, 'hitbox.damage', dict.damage)}`;
    return `${pctText} · ${countText} · ${dmgText}`;
  }
  return `${pctText} · ${countText}`;
}

function buildZoneAriaLabel(zone, normalized, locale) {
  const label = getZoneLabel(zone.key, locale);
  const stats = formatTooltipStats(zone, normalized, locale);
  return `${label}: ${stats}`;
}

/**
 * Renders the complete bilingual CS2 Hitbox SVG widget + synchronized breakdown rows.
 */
export function renderHitboxSvgHtml(hitgroupInput, options = {}) {
  const locale = options?.locale === 'fa' ? 'fa' : (options?.locale === 'en' ? 'en' : getLocale());
  const dict = HITBOX_COPY[locale];
  const compact = Boolean(options?.compact);
  const showLegend = options?.showLegend !== false;
  const showHeader = options?.showHeader !== false;
  const extraClass = String(options?.className || '').trim();
  const title = String(options?.title || copyText(locale, 'hitbox.title', dict.title));
  const subtitle = options?.subtitle !== undefined
    ? String(options.subtitle || '')
    : copyText(locale, 'hitbox.subtitle', dict.subtitle);

  const normalized = normalizeHitboxInput(hitgroupInput);

  // Optional average crosshair placement overlay (strictly null-safe)
  const am = options?.aimMechanics && typeof options.aimMechanics === 'object' ? options.aimMechanics : null;
  const chNumOrNull = (v) => {
    if (v === null || v === undefined || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const chDeg = chNumOrNull(am?.crosshair_placement_deg);
  const chYaw = chNumOrNull(am?.crosshair_offset_yaw_deg);
  const chPitch = chNumOrNull(am?.crosshair_offset_pitch_deg);
  const chDistU = chNumOrNull(am?.crosshair_avg_distance_u);
  const chHasTotal = chDeg !== null && chDeg >= 0;
  const chHasDir = chYaw !== null && chPitch !== null;
  const headX = 110;
  const headY = 42;
  let crosshairSvgOverlay = '';
  let crosshairNoteHtml = '';
  if (chHasTotal || chHasDir) {
    const isFa = locale === 'fa';
    const fmtDec = (val, d = 1) => {
      const s = Number(val).toFixed(d);
      return isFa ? toPersianDigits(s) : s;
    };
    const ringRadius = chHasTotal ? Math.max(16, Math.min(82, chDeg * 6.8)) : 0;
    const ringMarkup = chHasTotal
      ? `<circle cx="${headX}" cy="${headY}" r="${ringRadius.toFixed(1)}" class="cs2-hitbox__ch-ring" />`
      : '';

    if (chHasDir) {
      const distForProj = chDistU !== null && chDistU > 0 ? chDistU : 850;
      const dxWorld = distForProj * Math.tan((chYaw * Math.PI) / 180);
      const dyWorld = distForProj * Math.tan((chPitch * Math.PI) / 180);
      // Scale aligned to CS2 standing model (~64u eye-to-feet ≈ 326px => ~4.5 px/u visual fit)
      const pxPerUnit = 4.5;
      const rawCx = headX + dxWorld * pxPerUnit;
      const rawCy = headY + dyWorld * pxPerUnit;
      const cx = Math.max(24, Math.min(196, rawCx));
      const cy = Math.max(18, Math.min(368, rawCy));
      const clamped = Math.abs(rawCx - cx) > 0.5 || Math.abs(rawCy - cy) > 0.5;
      const distLineLen = Math.hypot(cx - headX, cy - headY);
      const lineMarkup = distLineLen >= 4
        ? `<line x1="${headX}" y1="${headY}" x2="${cx.toFixed(1)}" y2="${cy.toFixed(1)}" class="cs2-hitbox__ch-line" />`
        : '';

      const absY = Math.abs(chPitch);
      const absX = Math.abs(chYaw);
      const vDirLabel = absY < 0.15
        ? (isFa ? 'هم‌سطح سر' : 'head level')
        : chPitch > 0
          ? (isFa ? `${fmtDec(absY, 1)}° پایین‌تر` : `${fmtDec(absY, 1)}° low`)
          : (isFa ? `${fmtDec(absY, 1)}° بالاتر` : `${fmtDec(absY, 1)}° high`);
      const hDirLabel = absX < 0.15
        ? ''
        : chYaw > 0
          ? (isFa ? `${fmtDec(absX, 1)}° راست` : `${fmtDec(absX, 1)}° right`)
          : (isFa ? `${fmtDec(absX, 1)}° چپ` : `${fmtDec(absX, 1)}° left`);
      const unitDistText = chDistU !== null && chDistU > 0
        ? (isFa
            ? `حدود ${toPersianDigits(String(Math.round(Math.hypot(dxWorld, dyWorld))))}u از سر (فاصلهٔ میانگین دوئل ${toPersianDigits(String(Math.round(chDistU)))}u)`
            : `~${Math.round(Math.hypot(dxWorld, dyWorld))}u from head (avg duel ${Math.round(chDistU)}u)`)
        : '';

      const zoneLabel = dyWorld <= 8
        ? (isFa ? 'سطح سر' : 'Head height')
        : dyWorld <= 16
          ? (isFa ? 'گردن / بالای سینه' : 'Neck / upper chest')
          : dyWorld <= 28
            ? (isFa ? 'سطح سینه' : 'Chest height')
            : dyWorld <= 42
              ? (isFa ? 'سطح شکم' : 'Stomach height')
              : (isFa ? 'پایین‌تنه' : 'Lower body');

      crosshairSvgOverlay = `
        <g class="cs2-hitbox__ch-overlay" aria-hidden="true">
          ${ringMarkup}
          <circle cx="${headX}" cy="${headY}" r="3.2" class="cs2-hitbox__ch-origin" />
          ${lineMarkup}
          <g transform="translate(${cx.toFixed(1)}, ${cy.toFixed(1)})" class="cs2-hitbox__ch-reticle${clamped ? ' is-clamped' : ''}">
            <circle cx="0" cy="0" r="10.5" class="cs2-hitbox__ch-halo" />
            <line x1="-11" y1="0" x2="-4" y2="0" class="cs2-hitbox__ch-tick" />
            <line x1="4" y1="0" x2="11" y2="0" class="cs2-hitbox__ch-tick" />
            <line x1="0" y1="-11" x2="0" y2="-4" class="cs2-hitbox__ch-tick" />
            <line x1="0" y1="4" x2="0" y2="11" class="cs2-hitbox__ch-tick" />
            <circle cx="0" cy="0" r="2.1" class="cs2-hitbox__ch-dot" />
          </g>
        </g>`;

      const biasParts = [vDirLabel, hDirLabel].filter(Boolean).join(' · ');
      crosshairNoteHtml = `
        <div class="cs2-hitbox__ch-card" data-hitbox-crosshair="directional">
          <div class="cs2-hitbox__ch-card-top">
            <span class="cs2-hitbox__ch-swatch" aria-hidden="true"></span>
            <strong class="cs2-hitbox__ch-title">${esc(isFa ? 'میانگین محل کراس‌هیر' : 'Avg Crosshair Position')}</strong>
            ${chHasTotal ? `<span class="cs2-hitbox__ch-deg num dir-ltr">${esc(`${fmtDec(chDeg, 1)}°`)}</span>` : ''}
          </div>
          <div class="cs2-hitbox__ch-meta">${esc(`${zoneLabel} · ${biasParts}`)}</div>
          ${unitDistText ? `<div class="cs2-hitbox__ch-sub num">${esc(unitDistText)}</div>` : ''}
        </div>`;
    } else if (chHasTotal) {
      crosshairSvgOverlay = `
        <g class="cs2-hitbox__ch-overlay" aria-hidden="true">
          ${ringMarkup}
          <circle cx="${headX}" cy="${headY}" r="3.2" class="cs2-hitbox__ch-origin" />
        </g>`;
      crosshairNoteHtml = `
        <div class="cs2-hitbox__ch-card is-ring-only" data-hitbox-crosshair="radial">
          <div class="cs2-hitbox__ch-card-top">
            <span class="cs2-hitbox__ch-swatch is-ring" aria-hidden="true"></span>
            <strong class="cs2-hitbox__ch-title">${esc(isFa ? 'میانگین فاصلهٔ کراس‌هیر از سر' : 'Avg Crosshair Offset')}</strong>
            <span class="cs2-hitbox__ch-deg num dir-ltr">${esc(`${fmtDec(chDeg, 1)}°`)}</span>
          </div>
          <div class="cs2-hitbox__ch-sub">${esc(isFa ? 'جهت دقیق (بالا/پایین، چپ/راست) برای دموهای جدید محاسبه می‌شود.' : 'Directional offset (up/down, left/right) is recorded on newly parsed demos.')}</div>
        </div>`;
    }
  }

  if (!normalized.available) {
    const emptyTitle = String(options?.unavailableTitle || copyText(locale, 'hitbox.unavailableTitle', dict.unavailableTitle));
    const emptyDesc = String(options?.unavailableDesc || copyText(locale, 'hitbox.unavailableDesc', dict.unavailableDesc));
    return `
      <section class="cs2-hitbox cs2-hitbox--unavailable${compact ? ' cs2-hitbox--compact' : ''}${extraClass ? ` ${esc(extraClass)}` : ''}" data-hitbox-root="1" data-hitbox-available="0" dir="${locale === 'fa' ? 'rtl' : 'ltr'}" aria-label="${esc(title)}">
        ${showHeader ? `
          <header class="cs2-hitbox__head">
            <div class="cs2-hitbox__titles">
              <h3 class="cs2-hitbox__title">${esc(title)}</h3>
              ${subtitle ? `<p class="cs2-hitbox__sub">${esc(subtitle)}</p>` : ''}
            </div>
          </header>` : ''}
        <div class="cs2-hitbox__empty-wrap">
          <div class="cs2-hitbox__empty-silhouette dir-ltr" aria-hidden="true">
            <svg class="cs2-hitbox__svg cs2-hitbox__svg--muted" viewBox="0 0 220 390" focusable="false">
              <path d="M110 20c13 0 22 9 22 22 0 11-7 21-15 24l4 8c18 2 32 10 38 22l15 58-4 54-16 2-5-47-6-32v49l-4 52 7 78 5 70H122l-7-66-5-58-5 58-7 66H68l5-70 7-78-4-52v-49l-6 32-5 47-16-2-4-54 15-58c6-12 20-20 38-22l4-8c-8-3-15-13-15-24 0-13 9-22 22-22z" fill="#141d26" stroke="#283545" stroke-width="2" />
            </svg>
          </div>
          <div class="cs2-hitbox__empty-copy">
            <strong class="cs2-hitbox__empty-title">${esc(emptyTitle)}</strong>
            <p class="cs2-hitbox__empty-desc">${esc(emptyDesc)}</p>
          </div>
        </div>
      </section>`;
  }

  const initialZoneKey =
    (options?.activeZone && HITBOX_ZONES.includes(options.activeZone) ? options.activeZone : null) ||
    normalized.topZone ||
    'head';
  const initialZone = normalized.zones[initialZoneKey] || normalized.zones.head;

  const hitsWord = copyText(locale, 'hitbox.hits', dict.hits);
  const hitSingularWord = copyText(locale, 'hitbox.hitSingular', dict.hitSingular);
  const dmgWord = copyText(locale, 'hitbox.damage', dict.damage);
  const summaryBits = [];
  if (normalized.damageOnly) {
    summaryBits.push(copyText(locale, 'hitbox.damageOnlyBadge', dict.damageOnlyBadge));
  } else {
    summaryBits.push(`${formatInt(normalized.totalHits, locale)} ${hitsWord}`);
    if (normalized.hasDamageData && normalized.totalDamage !== null) {
      summaryBits.push(`${formatInt(normalized.totalDamage, locale)} ${dmgWord}`);
    }
  }
  const summaryHtml = summaryBits
    .map((bit) => `<span>${esc(bit)}</span>`)
    .join('<span class="cs2-hitbox__dot" aria-hidden="true">·</span>');

  const zoneAttrs = (key) => {
    const z = normalized.zones[key];
    const isInitial = key === initialZoneKey;
    const fill = isInitial ? z.heat.activeFill : z.heat.fill;
    const stroke = isInitial ? z.heat.activeStroke : z.heat.stroke;
    const aria = buildZoneAriaLabel(z, normalized, locale);
    return `class="cs2-hitbox__zone${isInitial ? ' is-active' : ''}" data-hitbox-zone="${esc(key)}" data-zone-pct="${esc(String(z.pct))}" data-zone-count="${esc(z.count === null ? '' : String(z.count))}" data-zone-damage="${esc(z.damage === null ? '' : String(z.damage))}" data-fill="${esc(z.heat.fill)}" data-active-fill="${esc(z.heat.activeFill)}" data-stroke="${esc(z.heat.stroke)}" data-active-stroke="${esc(z.heat.activeStroke)}" tabindex="0" role="button" aria-pressed="${isInitial ? 'true' : 'false'}" aria-label="${esc(aria)}" style="--hb-fill:${esc(fill)};--hb-stroke:${esc(stroke)}"`;
  };

  const zHead = normalized.zones.head;
  const zChest = normalized.zones.chest;
  const zStomach = normalized.zones.stomach;
  const zArms = normalized.zones.arms;
  const zLegs = normalized.zones.legs;

  const pctTag = (z, localeStr) => (z.pct > 0 ? formatPct(z.pct, localeStr, 0) : '0%');

  const svgMarkup = `
    <svg class="cs2-hitbox__svg" viewBox="0 0 220 390" role="img" aria-label="${esc(copyText(locale, 'hitbox.ariaLabel', dict.ariaLabel))}">
      <defs>
        <pattern id="cs2-hb-grid" width="22" height="22" patternUnits="userSpaceOnUse">
          <path d="M 22 0 L 0 0 0 22" fill="none" stroke="rgba(148,163,184,0.08)" stroke-width="0.8"/>
        </pattern>
      </defs>
      <rect x="6" y="6" width="208" height="378" rx="12" fill="url(#cs2-hb-grid)" opacity="0.7" />
      <line x1="110" y1="14" x2="110" y2="376" stroke="rgba(148,163,184,0.12)" stroke-width="1" stroke-dasharray="3 5" aria-hidden="true" />
      <line x1="18" y1="114" x2="202" y2="114" stroke="rgba(148,163,184,0.09)" stroke-width="1" stroke-dasharray="3 5" aria-hidden="true" />

      <!-- Tactical Base Spine Underlay (non-interactive) -->
      <path d="M100 66h20l3 14h-26z M76 196h68l-6 20-28 8-28-8z" fill="#0d131b" stroke="#1f2c3a" stroke-width="1.2" aria-hidden="true" />

      <!-- ZONE 1: HEAD -->
      <g ${zoneAttrs('head')}>
        <title>${esc(buildZoneAriaLabel(zHead, normalized, locale))}</title>
        <path d="M89 39c0-13 9-22 21-22s21 9 21 22c0 8-3 15-7 20-4 5-9 8-14 8s-10-3-14-8c-4-5-7-12-7-20z" />
        <path class="cs2-hitbox__detail" d="M92 34c4-9 11-12 18-12s14 3 18 12M97 44h26" fill="none" />
      </g>

      <!-- ZONE 2: CHEST -->
      <g ${zoneAttrs('chest')}>
        <title>${esc(buildZoneAriaLabel(zChest, normalized, locale))}</title>
        <path d="M71 84c9-6 21-10 31-10h16c10 0 22 4 31 10l-4 62c-1 3-3 4-6 4H81c-3 0-5-1-6-4z" />
        <path class="cs2-hitbox__detail" d="M90 88h40l-4 44H94z" fill="none" />
      </g>

      <!-- ZONE 3: STOMACH -->
      <g ${zoneAttrs('stomach')}>
        <title>${esc(buildZoneAriaLabel(zStomach, normalized, locale))}</title>
        <path d="M76 154h68l-5 44c-1 4-13 14-29 14s-28-10-29-14z" />
        <path class="cs2-hitbox__detail" d="M82 182h56" fill="none" />
      </g>

      <!-- ZONE 4: ARMS (Symmetrical Left + Right) -->
      <g ${zoneAttrs('arms')}>
        <title>${esc(buildZoneAriaLabel(zArms, normalized, locale))}</title>
        <!-- Left Arm -->
        <path d="M67 86c-11 4-18 13-22 28l-11 48c-2 8-1 16 1 24l4 24c1 5 5 8 10 8s9-4 9-10l-3-22 7-37 6-36z" />
        <!-- Right Arm -->
        <path d="M153 86c11 4 18 13 22 28l11 48c2 8 1 16-1 24l-4 24c-1 5-5 8-10 8s-9-4-9-10l3-22-7-37-6-36z" />
        <path class="cs2-hitbox__detail" d="M44 150h14M162 150h14" fill="none" />
      </g>

      <!-- ZONE 5: LEGS (Symmetrical Left + Right) -->
      <g ${zoneAttrs('legs')}>
        <title>${esc(buildZoneAriaLabel(zLegs, normalized, locale))}</title>
        <!-- Left Leg -->
        <path d="M76 206l30 10-3 66-5 68c0 9-4 18-13 18H72c-4 0-7-3-6-8l4-34-1-44 2-56z" />
        <!-- Right Leg -->
        <path d="M144 206l-30 10 3 66 5 68c0 9 4 18 13 18h13c4 0 7-3 6-8l-4-34 1-44-2-56z" />
        <path class="cs2-hitbox__detail" d="M74 282h24M122 282h24" fill="none" />
      </g>

      <!-- On-silhouette Percentage Readouts (tabular contrast) -->
      <g class="cs2-hitbox__svg-labels" aria-hidden="true">
        <text x="155" y="42" class="cs2-hitbox__svg-pct" text-anchor="start">${esc(pctTag(zHead, locale))}</text>
        <line x1="132" y1="39" x2="151" y2="39" class="cs2-hitbox__svg-leader" />
        <text x="110" y="117" class="cs2-hitbox__svg-pct" text-anchor="middle">${esc(pctTag(zChest, locale))}</text>
        <text x="110" y="177" class="cs2-hitbox__svg-pct" text-anchor="middle">${esc(pctTag(zStomach, locale))}</text>
        <text x="27" y="144" class="cs2-hitbox__svg-pct" text-anchor="middle">${esc(pctTag(zArms, locale))}</text>
        <text x="193" y="144" class="cs2-hitbox__svg-pct" text-anchor="middle">${esc(pctTag(zArms, locale))}</text>
        <text x="86" y="266" class="cs2-hitbox__svg-pct" text-anchor="middle">${esc(pctTag(zLegs, locale))}</text>
        <text x="134" y="266" class="cs2-hitbox__svg-pct" text-anchor="middle">${esc(pctTag(zLegs, locale))}</text>
      </g>
      ${crosshairSvgOverlay}
    </svg>`;

  const legendHtml = showLegend
    ? `
      <div class="cs2-hitbox__breakdown" role="list" aria-label="${esc(title)}">
        ${HITBOX_ZONES.map((key) => {
          const z = normalized.zones[key];
          const isInitial = key === initialZoneKey;
          const label = getZoneLabel(key, locale);
          const pctStr = formatPct(z.pct, locale, 1);
          const metaStr = normalized.damageOnly || z.count === null
            ? copyText(locale, 'hitbox.damageOnlyBadge', dict.damageOnlyBadge)
            : `${formatInt(z.count, locale)} ${z.count === 1 ? hitSingularWord : hitsWord}${normalized.hasDamageData && z.damage !== null ? ` · ${formatInt(z.damage, locale)} ${dmgWord}` : ''}`;
          const barW = Math.max(0, Math.min(100, z.pct));
          return `
            <button
              type="button"
              class="cs2-hitbox__row${isInitial ? ' is-active' : ''}${z.pct <= 0 ? ' is-zero' : ''}"
              data-hitbox-zone="${esc(key)}"
              aria-pressed="${isInitial ? 'true' : 'false'}"
              aria-label="${esc(buildZoneAriaLabel(z, normalized, locale))}"
              style="--hb-bar:${esc(z.heat.bar)}"
            >
              <div class="cs2-hitbox__row-top">
                <span class="cs2-hitbox__row-name">
                  <span class="cs2-hitbox__swatch" aria-hidden="true"></span>
                  <span>${esc(label)}</span>
                </span>
                <span class="cs2-hitbox__row-pct num">${esc(pctStr)}</span>
              </div>
              <div class="cs2-hitbox__track" aria-hidden="true">
                <span class="cs2-hitbox__fill" style="width:${esc(String(barW))}%"></span>
              </div>
              <div class="cs2-hitbox__row-meta num">${esc(metaStr)}</div>
            </button>`;
        }).join('')}
        ${normalized.otherCount > 0 ? `
          <p class="cs2-hitbox__other-note">
            <span>${esc(copyText(locale, 'hitbox.otherNote', dict.otherNote))}</span>
            <strong class="num">${esc(formatInt(normalized.otherCount, locale))} ${esc(hitsWord)}${normalized.hasDamageData && normalized.otherDamage > 0 ? ` · ${esc(formatInt(normalized.otherDamage, locale))} ${esc(dmgWord)}` : ''}</strong>
          </p>` : ''}
        <p class="cs2-hitbox__hint">${esc(copyText(locale, 'hitbox.selectHint', dict.selectHint))}</p>
      </div>`
    : '';

  const initLabel = getZoneLabel(initialZone.key, locale);
  const initPct = formatPct(initialZone.pct, locale, 1);
  const initCounts = normalized.damageOnly || initialZone.count === null
    ? ''
    : `${formatInt(initialZone.count, locale)} ${initialZone.count === 1 ? hitSingularWord : hitsWord}${normalized.hasDamageData && initialZone.damage !== null ? ` · ${formatInt(initialZone.damage, locale)} ${dmgWord}` : ''}`;

  const payloadJson = JSON.stringify({
    locale,
    damageOnly: normalized.damageOnly,
    hasDamageData: normalized.hasDamageData,
    initialZone: initialZoneKey,
    zones: HITBOX_ZONES.reduce((acc, k) => {
      const z = normalized.zones[k];
      acc[k] = {
        label: getZoneLabel(k, locale),
        pct: formatPct(z.pct, locale, 1),
        counts: normalized.damageOnly || z.count === null
          ? copyText(locale, 'hitbox.damageOnlyBadge', dict.damageOnlyBadge)
          : `${formatInt(z.count, locale)} ${z.count === 1 ? hitSingularWord : hitsWord}${normalized.hasDamageData && z.damage !== null ? ` · ${formatInt(z.damage, locale)} ${dmgWord}` : ''}`,
        bar: z.heat.bar,
      };
      return acc;
    }, {}),
  });

  return `
    <section
      class="cs2-hitbox${compact ? ' cs2-hitbox--compact' : ''}${extraClass ? ` ${esc(extraClass)}` : ''}"
      data-hitbox-root="1"
      data-hitbox-available="1"
      data-hitbox-payload="${esc(payloadJson)}"
      dir="${locale === 'fa' ? 'rtl' : 'ltr'}"
      aria-label="${esc(title)}"
    >
      ${showHeader ? `
        <header class="cs2-hitbox__head">
          <div class="cs2-hitbox__titles">
            <h3 class="cs2-hitbox__title">${esc(title)}</h3>
            ${subtitle ? `<p class="cs2-hitbox__sub">${esc(subtitle)}</p>` : ''}
          </div>
          <div class="meta-row cs2-hitbox__summary num">${summaryHtml}</div>
        </header>` : ''}

      <div class="cs2-hitbox__grid">
        <div class="cs2-hitbox__stage" data-hitbox-stage>
          <div class="cs2-hitbox__svg-frame dir-ltr">
            ${svgMarkup}
          </div>
          <div
            class="cs2-hitbox__tooltip is-pinned"
            data-hitbox-tooltip
            role="status"
            aria-live="polite"
            style="--hb-tip-accent:${esc(initialZone.heat.bar)}"
          >
            <div class="cs2-hitbox__tip-top">
              <span class="cs2-hitbox__tip-swatch" aria-hidden="true"></span>
              <strong class="cs2-hitbox__tip-name" data-tip-name>${esc(initLabel)}</strong>
              <span class="cs2-hitbox__tip-pct num" data-tip-pct>${esc(initPct)}</span>
            </div>
            <div class="cs2-hitbox__tip-meta num" data-tip-meta>${esc(initCounts)}</div>
          </div>
          ${crosshairNoteHtml}
        </div>
        ${legendHtml}
      </div>
    </section>`;
}

/**
 * Attaches synchronized hover, tap, keyboard, and tooltip positioning handlers
 * to any rendered [data-hitbox-root] container. Safe against missing DOM in SSR.
 */
export function bindHitboxInteractions(rootEl) {
  if (!rootEl || typeof rootEl.querySelector !== 'function') {
    return { destroy: () => {}, selectZone: () => {}, clearSelection: () => {} };
  }

  const root = rootEl.matches?.('[data-hitbox-root]')
    ? rootEl
    : rootEl.querySelector('[data-hitbox-root]');
  if (!root || root.getAttribute('data-hitbox-available') !== '1') {
    return { destroy: () => {}, selectZone: () => {}, clearSelection: () => {} };
  }

  let payload = null;
  try {
    payload = JSON.parse(root.getAttribute('data-hitbox-payload') || 'null');
  } catch {
    payload = null;
  }

  const stage = root.querySelector('[data-hitbox-stage]');
  const tooltip = root.querySelector('[data-hitbox-tooltip]');
  const tipName = tooltip?.querySelector('[data-tip-name]');
  const tipPct = tooltip?.querySelector('[data-tip-pct]');
  const tipMeta = tooltip?.querySelector('[data-tip-meta]');
  const allTargets = Array.from(root.querySelectorAll('[data-hitbox-zone]'));

  let pinnedZone = payload?.initialZone || null;
  let hoveredZone = null;

  const applyZoneColors = (zoneEl, active) => {
    const fill = active ? zoneEl.getAttribute('data-active-fill') : zoneEl.getAttribute('data-fill');
    const stroke = active ? zoneEl.getAttribute('data-active-stroke') : zoneEl.getAttribute('data-stroke');
    if (fill) zoneEl.style.setProperty('--hb-fill', fill);
    if (stroke) zoneEl.style.setProperty('--hb-stroke', stroke);
  };

  const renderZoneState = (activeKey) => {
    const hasActive = Boolean(activeKey && HITBOX_ZONES.includes(activeKey));
    for (const el of allTargets) {
      const zKey = el.getAttribute('data-hitbox-zone');
      const isMatch = hasActive && zKey === activeKey;
      el.classList.toggle('is-active', isMatch);
      el.classList.toggle('is-dimmed', hasActive && !isMatch);
      el.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
      if (el.tagName && el.tagName.toLowerCase() === 'g') {
        applyZoneColors(el, isMatch);
      }
    }

    if (tooltip && hasActive && payload?.zones?.[activeKey]) {
      const info = payload.zones[activeKey];
      if (tipName) tipName.textContent = info.label || activeKey;
      if (tipPct) tipPct.textContent = info.pct || '—';
      if (tipMeta) tipMeta.textContent = info.counts || '';
      if (info.bar) tooltip.style.setProperty('--hb-tip-accent', info.bar);
      tooltip.classList.add('is-visible');
    }
  };

  const positionFloatingTooltip = (ev) => {
    if (!stage || !tooltip || !ev || ev.pointerType === 'touch') return;
    if (typeof stage.getBoundingClientRect !== 'function') return;
    const isNarrow = typeof window !== 'undefined' && window.innerWidth <= 640;
    if (isNarrow) {
      tooltip.classList.add('is-pinned');
      tooltip.style.removeProperty('inset-block-start');
      tooltip.style.removeProperty('inset-inline-start');
      return;
    }
    const stageRect = stage.getBoundingClientRect();
    const tipRect = tooltip.getBoundingClientRect();
    if (!stageRect.width || !stageRect.height) return;
    const clientX = Number(ev.clientX);
    const clientY = Number(ev.clientY);
    if (!Number.isFinite(clientX) || !Number.isFinite(clientY)) return;

    const tipW = tipRect.width || 184;
    const tipH = tipRect.height || 58;
    const pad = 8;
    const relX = clientX - stageRect.left;
    const relY = clientY - stageRect.top;
    const clampedLeft = Math.max(pad, Math.min(stageRect.width - tipW - pad, relX + 12));
    const preferredTop = relY - tipH - 12;
    const clampedTop = preferredTop >= pad
      ? Math.min(stageRect.height - tipH - pad, preferredTop)
      : Math.max(pad, Math.min(stageRect.height - tipH - pad, relY + 14));

    const isRtlDoc = root.getAttribute('dir') === 'rtl';
    tooltip.classList.remove('is-pinned');
    tooltip.style.insetBlockStart = `${Math.round(clampedTop)}px`;
    if (isRtlDoc) {
      const fromRight = Math.max(pad, Math.min(stageRect.width - tipW - pad, stageRect.width - (clampedLeft + tipW)));
      tooltip.style.insetInlineStart = `${Math.round(fromRight)}px`;
    } else {
      tooltip.style.insetInlineStart = `${Math.round(clampedLeft)}px`;
    }
  };

  const dockTooltip = () => {
    if (!tooltip) return;
    tooltip.classList.add('is-pinned');
    tooltip.style.removeProperty('inset-block-start');
    tooltip.style.removeProperty('inset-inline-start');
  };

  const selectZone = (zoneKey) => {
    if (!HITBOX_ZONES.includes(zoneKey)) return;
    pinnedZone = zoneKey;
    renderZoneState(pinnedZone);
  };

  const clearSelection = () => {
    pinnedZone = payload?.initialZone || null;
    hoveredZone = null;
    dockTooltip();
    renderZoneState(pinnedZone);
  };

  const onPointerOver = (ev) => {
    if (ev.pointerType === 'touch') return;
    const target = ev.target?.closest?.('[data-hitbox-zone]');
    if (!target || !root.contains(target)) return;
    const zKey = target.getAttribute('data-hitbox-zone');
    if (!HITBOX_ZONES.includes(zKey)) return;
    hoveredZone = zKey;
    renderZoneState(hoveredZone);
    if (target.tagName?.toLowerCase() === 'g' || target.closest('.cs2-hitbox__svg')) {
      positionFloatingTooltip(ev);
    } else {
      dockTooltip();
    }
  };

  const onPointerMove = (ev) => {
    if (ev.pointerType === 'touch' || !hoveredZone) return;
    const svgZone = ev.target?.closest?.('svg [data-hitbox-zone]');
    if (svgZone && root.contains(svgZone)) {
      positionFloatingTooltip(ev);
    }
  };

  const onPointerLeave = () => {
    hoveredZone = null;
    dockTooltip();
    renderZoneState(pinnedZone);
  };

  const onClick = (ev) => {
    const target = ev.target?.closest?.('[data-hitbox-zone]');
    if (!target || !root.contains(target)) return;
    const zKey = target.getAttribute('data-hitbox-zone');
    if (!HITBOX_ZONES.includes(zKey)) return;
    pinnedZone = zKey;
    dockTooltip();
    renderZoneState(pinnedZone);
  };

  const onFocusIn = (ev) => {
    const target = ev.target?.closest?.('[data-hitbox-zone]');
    if (!target || !root.contains(target)) return;
    const zKey = target.getAttribute('data-hitbox-zone');
    if (!HITBOX_ZONES.includes(zKey)) return;
    pinnedZone = zKey;
    dockTooltip();
    renderZoneState(pinnedZone);
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      clearSelection();
      return;
    }
    if (ev.key !== 'Enter' && ev.key !== ' ') return;
    const target = ev.target?.closest?.('[data-hitbox-zone]');
    if (!target || !root.contains(target)) return;
    if (target.tagName?.toLowerCase() === 'g') {
      ev.preventDefault();
      const zKey = target.getAttribute('data-hitbox-zone');
      selectZone(zKey);
    }
  };

  root.addEventListener('pointerover', onPointerOver);
  root.addEventListener('pointermove', onPointerMove);
  root.addEventListener('pointerleave', onPointerLeave);
  root.addEventListener('click', onClick);
  root.addEventListener('focusin', onFocusIn);
  root.addEventListener('keydown', onKeyDown);

  renderZoneState(pinnedZone);

  return {
    destroy: () => {
      root.removeEventListener('pointerover', onPointerOver);
      root.removeEventListener('pointermove', onPointerMove);
      root.removeEventListener('pointerleave', onPointerLeave);
      root.removeEventListener('click', onClick);
      root.removeEventListener('focusin', onFocusIn);
      root.removeEventListener('keydown', onKeyDown);
    },
    selectZone,
    clearSelection,
  };
}

/**
 * High-level mount helper that renders and binds the Hitbox SVG component inside a container.
 */
export function mountHitboxSvg(container, hitgroupInput, options = {}) {
  if (!container) {
    return { destroy: () => {}, update: () => {}, selectZone: () => {} };
  }
  let currentInput = hitgroupInput;
  let currentOptions = { ...options };
  let binding = { destroy: () => {}, selectZone: () => {}, clearSelection: () => {} };

  const render = () => {
    binding.destroy();
    container.innerHTML = renderHitboxSvgHtml(currentInput, currentOptions);
    binding = bindHitboxInteractions(container);
  };

  render();

  return {
    destroy: () => binding.destroy(),
    update: (nextInput, nextOpts = {}) => {
      currentInput = nextInput;
      currentOptions = { ...currentOptions, ...nextOpts };
      render();
    },
    selectZone: (zoneKey) => binding.selectZone(zoneKey),
    clearSelection: () => binding.clearSelection(),
  };
}
