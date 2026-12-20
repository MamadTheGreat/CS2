/* MatchMind CS2 Locale-Aware Popup Date Picker (Jalali / Gregorian)
 * Zero external dependencies. Supports accurate Solar Hijri (Jalali / شمسی)
 * in Persian ('fa', RTL) and Gregorian in English ('en', LTR).
 */
import { esc, fmtDigits, getLocale } from '../core/ui.js';

const FA_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

const FA_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

const EN_MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const EN_WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

function div(a, b) {
  return ~~(a / b);
}

function mod(a, b) {
  return a - ~~(a / b) * b;
}

const JALALI_BREAKS = [
  -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097, 2192,
  2262, 2324, 2394, 2456, 3178,
];

function jalCal(jy) {
  const bl = JALALI_BREAKS.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = JALALI_BREAKS[0];
  let jm;
  let jump = 0;

  if (jy < jp || jy >= JALALI_BREAKS[bl - 1]) {
    throw new Error(`Invalid Jalali year ${jy}`);
  }

  for (let i = 1; i < bl; i += 1) {
    jm = JALALI_BREAKS[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }

  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) {
    leapJ += 1;
  }

  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;

  if (jump - n < 6) {
    n = n - jump + div(jump + 4, 33) * 33;
  }
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;

  return { leap, gy, march };
}

function g2d(gy, gm, gd) {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn) {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function j2d(jy, jm, jd) {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

function d2j(jdn) {
  const gy = d2g(jdn).gy;
  let jy = gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(gy, 3, r.march);
  let k = jdn - jdn1f;
  let jm;
  let jd;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd };
}

export function isJalaliLeapYear(jy) {
  return jalCal(jy).leap === 0;
}

export function getJalaliMonthLength(jy, jm) {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return isJalaliLeapYear(jy) ? 30 : 29;
}

export function gregorianToJalali(gy, gm, gd) {
  return d2j(g2d(gy, gm, gd));
}

export function jalaliToGregorian(jy, jm, jd) {
  return d2g(j2d(jy, jm, jd));
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function toIsoYmd(gy, gm, gd) {
  return `${String(gy).padStart(4, '0')}-${pad2(gm)}-${pad2(gd)}`;
}

export function parseIsoYmd(raw) {
  const str = String(raw || '').trim();
  const match = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const gy = Number(match[1]);
    const gm = Number(match[2]);
    const gd = Number(match[3]);
    if (gy >= 1900 && gy <= 2100 && gm >= 1 && gm <= 12 && gd >= 1 && gd <= 31) {
      return { gy, gm, gd };
    }
  }
  const d = new Date(str);
  if (!Number.isNaN(d.getTime())) {
    return { gy: d.getUTCFullYear(), gm: d.getUTCMonth() + 1, gd: d.getUTCDate() };
  }
  const now = new Date();
  return { gy: now.getUTCFullYear(), gm: now.getUTCMonth() + 1, gd: now.getUTCDate() };
}

export function formatCalendarDisplayDate(isoValue, locale = getLocale()) {
  const { gy, gm, gd } = parseIsoYmd(isoValue);
  if (locale === 'fa') {
    const { jy, jm, jd } = gregorianToJalali(gy, gm, gd);
    return fmtDigits(`${jd} ${FA_MONTHS[jm - 1]} ${jy}`);
  }
  return `${EN_MONTHS[gm - 1]} ${gd}, ${gy}`;
}

export function buildCalendarMonthGrid({ year, month, locale = getLocale() }) {
  const isFa = locale === 'fa';
  if (isFa) {
    const daysInMonth = getJalaliMonthLength(year, month);
    const firstG = jalaliToGregorian(year, month, 1);
    // Saturday = 0 in Iranian week
    const jsDow = new Date(Date.UTC(firstG.gy, firstG.gm - 1, firstG.gd)).getUTCDay();
    const startOffset = (jsDow + 1) % 7;
    const cells = [];
    for (let i = 0; i < startOffset; i += 1) cells.push(null);
    for (let d = 1; d <= daysInMonth; d += 1) {
      const g = jalaliToGregorian(year, month, d);
      cells.push({
        day: d,
        iso: toIsoYmd(g.gy, g.gm, g.gd),
      });
    }
    return {
      title: `${FA_MONTHS[month - 1]} ${fmtDigits(year)}`,
      weekdays: FA_WEEKDAYS,
      cells,
    };
  }

  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const startOffset = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const cells = [];
  for (let i = 0; i < startOffset; i += 1) cells.push(null);
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({
      day: d,
      iso: toIsoYmd(year, month, d),
    });
  }
  return {
    title: `${EN_MONTHS[month - 1]} ${year}`,
    weekdays: EN_WEEKDAYS,
    cells,
  };
}

export function attachDatePicker(containerEl, { value, locale = getLocale(), onSelect } = {}) {
  if (!containerEl) return { destroy: () => {}, getValue: () => '' };

  const isFa = locale === 'fa';
  let selectedG = parseIsoYmd(value);
  let selectedIso = toIsoYmd(selectedG.gy, selectedG.gm, selectedG.gd);
  let isOpen = false;

  const initView = () => {
    if (isFa) {
      const j = gregorianToJalali(selectedG.gy, selectedG.gm, selectedG.gd);
      return { year: j.jy, month: j.jm };
    }
    return { year: selectedG.gy, month: selectedG.gm };
  };

  let view = initView();

  const todayIso = (() => {
    const n = new Date();
    return toIsoYmd(n.getFullYear(), n.getMonth() + 1, n.getDate());
  })();

  const renderPicker = () => {
    const displayStr = formatCalendarDisplayDate(selectedIso, locale);
    let popoverHtml = '';
    if (isOpen) {
      const grid = buildCalendarMonthGrid({ year: view.year, month: view.month, locale });
      const prevArrow = isFa ? '›' : '‹';
      const nextArrow = isFa ? '‹' : '›';
      popoverHtml = `
        <div class="mm-cal-pop" role="dialog" aria-label="${esc(isFa ? 'تقویم شمسی' : 'Calendar picker')}" dir="${isFa ? 'rtl' : 'ltr'}">
          <div class="mm-cal-head">
            <button type="button" class="mm-cal-nav" data-cal-action="prev-month" aria-label="${esc(isFa ? 'ماه قبل' : 'Previous month')}">${prevArrow}</button>
            <strong class="mm-cal-title">${esc(grid.title)}</strong>
            <button type="button" class="mm-cal-nav" data-cal-action="next-month" aria-label="${esc(isFa ? 'ماه بعد' : 'Next month')}">${nextArrow}</button>
          </div>
          <div class="mm-cal-weekdays">
            ${grid.weekdays.map((wd) => `<span>${esc(wd)}</span>`).join('')}
          </div>
          <div class="mm-cal-days">
            ${grid.cells
              .map((cell) => {
                if (!cell) return `<span class="mm-cal-empty" aria-hidden="true"></span>`;
                const isSelected = cell.iso === selectedIso;
                const isToday = cell.iso === todayIso;
                return `<button type="button" class="mm-cal-day${isSelected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}" data-cal-iso="${esc(cell.iso)}" aria-pressed="${isSelected ? 'true' : 'false'}">${esc(fmtDigits(cell.day))}</button>`;
              })
              .join('')}
          </div>
          <div class="mm-cal-foot">
            <button type="button" class="mm-cal-today" data-cal-action="pick-today">${esc(isFa ? 'امروز' : 'Today')}</button>
            <span class="mm-cal-hint">${esc(isFa ? 'تقویم شمسی' : 'Gregorian')}</span>
          </div>
        </div>`;
    }

    containerEl.innerHTML = `
      <div class="mm-datepicker">
        <button type="button" class="input mm-datepicker__trigger" data-cal-action="toggle" aria-expanded="${isOpen ? 'true' : 'false'}">
          <span class="mm-datepicker__val">${esc(displayStr)}</span>
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
            <rect x="3" y="4" width="18" height="18" rx="2"></rect>
            <line x1="16" y1="2" x2="16" y2="6"></line>
            <line x1="8" y1="2" x2="8" y2="6"></line>
            <line x1="3" y1="10" x2="21" y2="10"></line>
          </svg>
        </button>
        ${popoverHtml}
      </div>`;
  };

  const shiftMonth = (delta) => {
    let m = view.month + delta;
    let y = view.year;
    if (m < 1) {
      m = 12;
      y -= 1;
    } else if (m > 12) {
      m = 1;
      y += 1;
    }
    view = { year: y, month: m };
    renderPicker();
  };

  const onClick = (ev) => {
    const target = ev.target;
    if (!target || !target.closest) return;

    const actionEl = target.closest('[data-cal-action]');
    if (actionEl) {
      ev.stopPropagation();
      const act = actionEl.getAttribute('data-cal-action');
      if (act === 'toggle') {
        isOpen = !isOpen;
        if (isOpen) view = initView();
        renderPicker();
        return;
      }
      if (act === 'prev-month') {
        shiftMonth(-1);
        return;
      }
      if (act === 'next-month') {
        shiftMonth(1);
        return;
      }
      if (act === 'pick-today') {
        selectedG = parseIsoYmd(todayIso);
        selectedIso = todayIso;
        view = initView();
        isOpen = false;
        renderPicker();
        if (typeof onSelect === 'function') onSelect(selectedIso);
        return;
      }
    }

    const dayBtn = target.closest('[data-cal-iso]');
    if (dayBtn) {
      ev.stopPropagation();
      const iso = dayBtn.getAttribute('data-cal-iso');
      if (iso) {
        selectedG = parseIsoYmd(iso);
        selectedIso = iso;
        isOpen = false;
        renderPicker();
        if (typeof onSelect === 'function') onSelect(selectedIso);
      }
    }
  };

  const onDocClick = (ev) => {
    if (!isOpen) return;
    if (ev.target && containerEl.contains(ev.target)) return;
    isOpen = false;
    renderPicker();
  };

  const onKeyDown = (ev) => {
    if (isOpen && ev.key === 'Escape') {
      ev.stopPropagation();
      isOpen = false;
      renderPicker();
    }
  };

  containerEl.addEventListener('click', onClick);
  document.addEventListener('click', onDocClick);
  document.addEventListener('keydown', onKeyDown);

  renderPicker();

  return {
    getValue: () => selectedIso,
    setValue: (nextVal) => {
      selectedG = parseIsoYmd(nextVal);
      selectedIso = toIsoYmd(selectedG.gy, selectedG.gm, selectedG.gd);
      view = initView();
      renderPicker();
    },
    destroy: () => {
      containerEl.removeEventListener('click', onClick);
      document.removeEventListener('click', onDocClick);
      document.removeEventListener('keydown', onKeyDown);
    },
  };
}
