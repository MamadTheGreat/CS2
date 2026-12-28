/* CS2 Coach Workspace Core UI Utilities (v2.0)
 * Toast notifications, confirm modal, skeleton presets, empty states,
 * and tabular LTR/RTL locale-safe formatters.
 */

const LOCALE_STORAGE_KEY = 'cs2_locale_v1';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getLocale() {
  try {
    if (typeof window !== 'undefined' && window.CS2I18n?.getLocale) {
      return window.CS2I18n.getLocale() === 'fa' ? 'fa' : 'en';
    }
    const htmlLang = typeof document !== 'undefined' ? document.documentElement?.lang : '';
    return String(htmlLang || '').toLowerCase().startsWith('fa') ? 'fa' : 'en';
  } catch {
    return 'en';
  }
}

export function isRtl() {
  return getLocale() === 'fa';
}

export function t(key, vars = {}, fallback = '') {
  try {
    if (typeof window !== 'undefined' && window.CS2I18n?.t) {
      return window.CS2I18n.t(key, vars, fallback || key);
    }
  } catch {}
  return fallback || key;
}

export function syncDocumentLocale(locale) {
  const next = locale === 'fa' ? 'fa' : 'en';
  try {
    if (typeof window !== 'undefined' && window.CS2I18n?.setLocale) {
      window.CS2I18n.setLocale(next);
    }
  } catch {}
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    }
  } catch {}
  if (typeof document !== 'undefined' && document.documentElement) {
    document.documentElement.setAttribute('lang', next);
    document.documentElement.setAttribute('dir', next === 'fa' ? 'rtl' : 'ltr');
    document.documentElement.setAttribute('data-locale', next);
  }
  return next;
}

export function toPersianDigits(input) {
  return String(input ?? '').replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function fmtDigits(rootOrStr) {
  if (typeof rootOrStr === 'string' || typeof rootOrStr === 'number') {
    const raw = String(rootOrStr);
    return getLocale() === 'fa' ? toPersianDigits(raw) : raw;
  }
  if (
    getLocale() !== 'fa' ||
    !rootOrStr ||
    typeof document === 'undefined' ||
    typeof document.createTreeWalker !== 'function'
  ) {
    return rootOrStr;
  }
  const walker = document.createTreeWalker(rootOrStr, NodeFilter.SHOW_TEXT);
  const nodes = [];
  while (walker.nextNode()) {
    const node = walker.currentNode;
    const parent = node?.parentElement;
    if (!parent) continue;
    if (
      typeof parent.closest === 'function' &&
      parent.closest('script, style, svg, code, pre, .entity-name-ltr, .dir-ltr, .radar-canvas-frame, .scoreboard-num')
    ) {
      continue;
    }
    nodes.push(node);
  }
  for (const node of nodes) {
    const next = toPersianDigits(node.nodeValue);
    if (next !== node.nodeValue) {
      node.nodeValue = next;
    }
  }
  return rootOrStr;
}

export function fmtNum(value, decimals = 0) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const fixed = decimals > 0 ? num.toFixed(decimals) : String(Math.round(num));
  if (typeof window !== 'undefined' && window.CS2I18n?.formatNumber) {
    return window.CS2I18n.formatNumber(Number(fixed), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
  }
  return fmtDigits(fixed);
}

export function fmtPct(value, decimals = 1) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const label = fmtNum(num, decimals);
  return getLocale() === 'fa' ? `${label}٪` : `${label}%`;
}

export function fmtSignedDelta(value, decimals = 1, unit = '') {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const sign = num > 0 ? '+' : num < 0 ? '-' : '';
  const absFormatted = fmtNum(Math.abs(num), decimals);
  return `${sign}${absFormatted}${unit}`;
}

export function fmtDate(value, intlOpts = { year: 'numeric', month: 'short', day: 'numeric' }) {
  if (!value) return '—';
  try {
    if (typeof window !== 'undefined' && window.CS2I18n?.formatDate) {
      return window.CS2I18n.formatDate(value, intlOpts);
    }
  } catch {}
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString().slice(0, 10);
}

const BYOK_ERROR_TITLE_KEYS = Object.freeze({
  BYOK_INVALID_KEY: 'byokErr.titleInvalid',
  BYOK_QUOTA_EXCEEDED: 'byokErr.titleQuota',
  BYOK_REGION_BLOCKED: 'byokErr.titleRegion',
  BYOK_PERMISSION_DENIED: 'byokErr.titlePermission',
  BYOK_MODEL_UNAVAILABLE: 'byokErr.titleModel',
  BYOK_TIMEOUT: 'byokErr.titleTimeout',
  BYOK_TEST_FAILED: 'byokErr.titleGeneric',
});

export function byokErrorTitle(code) {
  const clean = String(code || '').trim();
  const key = BYOK_ERROR_TITLE_KEYS[clean] || 'byokErr.titleGeneric';
  return t(key, {}, clean || 'Personal key error');
}

let toastSeq = 0;

export function toast(message, variantOrError = 'info', durationMs = 3600) {
  if (typeof document === 'undefined') return null;
  const root = document.getElementById('toast-root');
  if (!root) return null;

  let variant = 'info';
  if (variantOrError === true || variantOrError === 'error' || variantOrError === 'danger') {
    variant = 'danger';
  } else if (variantOrError === 'ok' || variantOrError === 'success') {
    variant = 'ok';
  } else if (variantOrError === 'warn' || variantOrError === 'warning') {
    variant = 'warn';
  } else if (variantOrError === false) {
    variant = 'ok';
  }

  const item = document.createElement('div');
  const id = `cs2-toast-${++toastSeq}`;
  item.id = id;
  item.className = `toast toast--${variant}`;
  item.setAttribute('role', variant === 'danger' ? 'alert' : 'status');
  item.innerHTML = `
    <span>${esc(message)}</span>
    <button type="button" class="toast__close" aria-label="${esc(t('shellExtra.confirmCancel', {}, 'Dismiss'))}">✕</button>
  `;

  const removeItem = () => {
    if (item.parentNode) item.parentNode.removeChild(item);
  };

  const closeBtn = item.querySelector('.toast__close');
  if (closeBtn) closeBtn.addEventListener('click', removeItem);
  root.appendChild(item);

  while (root.children.length > 4) {
    root.removeChild(root.firstElementChild);
  }

  if (durationMs > 0) {
    setTimeout(removeItem, durationMs);
  }
  return item;
}

let bodyScrollLockCount = 0;

export function lockBodyScroll() {
  if (typeof document === 'undefined') return;
  bodyScrollLockCount += 1;
  document.documentElement?.classList?.add('is-modal-open');
  document.body?.classList?.add('is-modal-open');
}

export function unlockBodyScroll() {
  if (typeof document === 'undefined') return;
  bodyScrollLockCount = Math.max(0, bodyScrollLockCount - 1);
  if (bodyScrollLockCount === 0) {
    document.documentElement?.classList?.remove('is-modal-open');
    document.body?.classList?.remove('is-modal-open');
  }
}

let activeModalCleanup = null;

export function closeModal() {
  if (typeof activeModalCleanup === 'function') {
    const fn = activeModalCleanup;
    activeModalCleanup = null;
    fn(false);
  } else if (typeof document !== 'undefined') {
    const root = document.getElementById('modal-root');
    if (root) root.innerHTML = '';
  }
}

export function showConfirmModal(opts = {}) {
  if (typeof document === 'undefined') return Promise.resolve(false);
  closeModal();

  const {
    title = t('shellExtra.confirmTitle', {}, 'Confirm Action'),
    description = '',
    details = [],
    confirmLabel = t('shellExtra.confirmYes', {}, 'Confirm'),
    cancelLabel = t('shellExtra.confirmCancel', {}, 'Cancel'),
    danger = true,
  } = opts || {};

  const root = document.getElementById('modal-root');
  if (!root) return Promise.resolve(false);

  const prevFocused = document.activeElement;
  const detailsList = Array.isArray(details) ? details.filter(Boolean) : [];
  const detailsHtml = detailsList.length
    ? `<div class="card card--surface-2 stack stack--sm">${detailsList
        .map((d) =>
          typeof d === 'string'
            ? `<div class="text-sm text-secondary">${esc(d)}</div>`
            : `<div class="cluster cluster--between text-sm"><span class="text-muted">${esc(d.label || '')}</span><strong class="${d.ltr ? 'entity-name-ltr' : ''}">${esc(d.value || '')}</strong></div>`
        )
        .join('')}</div>`
    : '';

  return new Promise((resolve) => {
    const backdrop = document.createElement('div');
    backdrop.className = 'modal-backdrop is-open';
    backdrop.innerHTML = `
      <div class="modal modal--sm" role="dialog" aria-modal="true" aria-labelledby="cs2-confirm-title">
        <div class="modal__head">
          <h2 class="modal__title" id="cs2-confirm-title">${esc(title)}</h2>
          <button type="button" class="modal__close" data-modal-cancel aria-label="${esc(cancelLabel)}">✕</button>
        </div>
        <div class="modal__body">
          ${description ? `<p class="text-sm text-secondary">${esc(description)}</p>` : ''}
          ${detailsHtml}
        </div>
        <div class="modal__foot">
          <button type="button" class="btn btn--outline" data-modal-cancel>${esc(cancelLabel)}</button>
          <button type="button" class="btn ${danger ? 'btn--danger' : 'btn--primary'}" data-modal-confirm>${esc(confirmLabel)}</button>
        </div>
      </div>
    `;

    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      activeModalCleanup = null;
      document.removeEventListener('keydown', onKeyDown);
      unlockBodyScroll();
      if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
      if (prevFocused && typeof prevFocused.focus === 'function') {
        try {
          prevFocused.focus();
        } catch {}
      }
      resolve(Boolean(result));
    };

    const onKeyDown = (ev) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(false);
      }
    };

    activeModalCleanup = finish;
    lockBodyScroll();
    document.addEventListener('keydown', onKeyDown);

    backdrop.addEventListener('click', (ev) => {
      if (ev.target === backdrop) finish(false);
    });
    const confirmBtn = backdrop.querySelector('[data-modal-confirm]');
    if (confirmBtn) confirmBtn.addEventListener('click', () => finish(true));
    backdrop.querySelectorAll('[data-modal-cancel]').forEach((btn) => {
      btn.addEventListener('click', () => finish(false));
    });

    root.appendChild(backdrop);
    if (confirmBtn && typeof confirmBtn.focus === 'function') {
      confirmBtn.focus();
    }
  });
}

export function showInfoModal(opts = {}) {
  if (typeof document === 'undefined') return () => {};
  closeModal();

  const {
    title = '',
    badge = '',
    sections = [],
    closeLabel = getLocale() === 'fa' ? 'بستن' : 'Close',
  } = opts || {};

  const root = document.getElementById('modal-root');
  if (!root) return () => {};

  const prevFocused = document.activeElement;
  const rows = (Array.isArray(sections) ? sections : [])
    .filter((s) => s && s.text)
    .map(
      (s) => `
        <div class="card card--surface-2 stack stack--sm">
          ${s.label ? `<strong class="text-xs text-muted">${esc(s.label)}</strong>` : ''}
          <p class="text-sm text-primary" style="margin:0;line-height:1.65">${esc(s.text)}</p>
        </div>`
    )
    .join('');

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop is-open';
  backdrop.innerHTML = `
    <div class="modal modal--sm" role="dialog" aria-modal="true" aria-labelledby="cs2-info-title">
      <div class="modal__head">
        <div class="stack stack--sm" style="gap:4px">
          ${badge ? `<span class="text-2xs text-muted">${esc(badge)}</span>` : ''}
          <h2 class="modal__title" id="cs2-info-title">${esc(title)}</h2>
        </div>
        <button type="button" class="modal__close" data-modal-close aria-label="${esc(closeLabel)}">✕</button>
      </div>
      <div class="modal__body">
        ${rows}
      </div>
      <div class="modal__foot">
        <button type="button" class="btn btn--primary btn--sm" data-modal-close>${esc(closeLabel)}</button>
      </div>
    </div>
  `;

  let closed = false;
  const finish = () => {
    if (closed) return;
    closed = true;
    activeModalCleanup = null;
    document.removeEventListener('keydown', onKeyDown);
    unlockBodyScroll();
    if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
    if (prevFocused && typeof prevFocused.focus === 'function') {
      try {
        prevFocused.focus();
      } catch {}
    }
  };

  const onKeyDown = (ev) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      finish();
    }
  };

  activeModalCleanup = finish;
  lockBodyScroll();
  document.addEventListener('keydown', onKeyDown);
  backdrop.addEventListener('click', (ev) => {
    if (ev.target === backdrop) finish();
  });
  backdrop.querySelectorAll('[data-modal-close]').forEach((btn) => {
    btn.addEventListener('click', finish);
  });

  root.appendChild(backdrop);
  const closeBtn = backdrop.querySelector('.modal__foot [data-modal-close]');
  if (closeBtn && typeof closeBtn.focus === 'function') {
    closeBtn.focus();
  }
  return finish;
}

export function renderSkeleton(preset = 'cards', count = 3) {
  if (preset === 'dashboard') {
    return `
      <div class="stack" aria-busy="true" aria-label="Loading workspace">
        <div class="skeleton" style="height:84px;width:100%"></div>
        <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px">
          <div class="skeleton" style="height:96px"></div>
          <div class="skeleton" style="height:96px"></div>
          <div class="skeleton" style="height:96px"></div>
          <div class="skeleton" style="height:96px"></div>
        </div>
        <div class="skeleton" style="height:260px;width:100%"></div>
      </div>`;
  }
  if (preset === 'table') {
    const rows = Array.from({ length: Math.max(2, count) })
      .map(() => `<div class="skeleton" style="height:44px;width:100%"></div>`)
      .join('');
    return `<div class="stack stack--sm" aria-busy="true">${rows}</div>`;
  }
  if (preset === 'detail') {
    return `
      <div class="stack" aria-busy="true">
        <div class="skeleton" style="height:120px;width:100%"></div>
        <div class="skeleton" style="height:42px;width:100%"></div>
        <div class="skeleton" style="height:320px;width:100%"></div>
      </div>`;
  }
  const cards = Array.from({ length: Math.max(1, count) })
    .map(() => `<div class="skeleton" style="height:128px;width:100%"></div>`)
    .join('');
  return `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:16px" aria-busy="true">${cards}</div>`;
}

export function renderEmptyState({
  title = '',
  description = '',
  ctaLabel = '',
  ctaHref = '',
  ctaAction = '',
  imageSrc = '',
} = {}) {
  const imgHtml = imageSrc
    ? `<img src="${esc(imageSrc)}" alt="" width="160" height="160" loading="lazy" style="border-radius:var(--r-md);object-fit:cover">`
    : '';
  let ctaHtml = '';
  if (ctaLabel && ctaHref) {
    ctaHtml = `<a class="btn btn--primary" href="${esc(ctaHref)}" data-nav-link>${esc(ctaLabel)}</a>`;
  } else if (ctaLabel && ctaAction) {
    ctaHtml = `<button type="button" class="btn btn--primary" data-action="${esc(ctaAction)}">${esc(ctaLabel)}</button>`;
  }
  return `
    <div class="empty-state">
      ${imgHtml}
      ${title ? `<h2 class="empty-state__title">${esc(title)}</h2>` : ''}
      ${description ? `<p class="empty-state__desc">${esc(description)}</p>` : ''}
      ${ctaHtml}
    </div>`;
}

export function scrollToPageTopInstant() {
  if (typeof window === 'undefined') return;
  try {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  } catch {
    window.scrollTo(0, 0);
  }
  if (typeof document !== 'undefined') {
    if (document.documentElement) document.documentElement.scrollTop = 0;
    if (document.body) document.body.scrollTop = 0;
  }
}

