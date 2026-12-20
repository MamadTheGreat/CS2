/* CS2 Coach Public Legal Pages Script (/about, /privacy)
 * Lightweight progressive enhancement: mobile drawer, locale persistence,
 * language section filter, and safe Google Sign-In handoff. Zero Firebase/Admin.
 */
(() => {
  'use strict';

  const LOCALE_STORAGE_KEY = 'cs2_locale_v1';
  const AUTH_INTENT_KEY = 'cs2_auth_intent';

  function setupDrawer() {
    const drawer = document.getElementById('legal-drawer');
    const backdrop = document.getElementById('legal-drawer-backdrop');
    const openBtn = document.querySelector('[data-drawer-open]');
    const closeBtn = document.querySelector('[data-drawer-close]');
    if (!drawer || !backdrop || !openBtn) return;

    let closeTimer = null;
    let lastTrigger = null;

    const getFocusable = () =>
      Array.from(
        drawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
      );

    const openDrawer = () => {
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      lastTrigger = openBtn;
      backdrop.hidden = false;
      drawer.hidden = false;
      drawer.setAttribute('aria-hidden', 'false');
      openBtn.setAttribute('aria-expanded', 'true');
      requestAnimationFrame(() => {
        backdrop.classList.add('is-open');
        drawer.classList.add('is-open');
        if (closeBtn) closeBtn.focus();
      });
    };

    const closeDrawer = (restore = true) => {
      if (drawer.hidden) return;
      backdrop.classList.remove('is-open');
      drawer.classList.remove('is-open');
      drawer.setAttribute('aria-hidden', 'true');
      openBtn.setAttribute('aria-expanded', 'false');
      closeTimer = setTimeout(() => {
        backdrop.hidden = true;
        drawer.hidden = true;
        closeTimer = null;
      }, 210);
      if (restore && lastTrigger && typeof lastTrigger.focus === 'function') {
        lastTrigger.focus();
      }
    };

    openBtn.addEventListener('click', () =>
      drawer.classList.contains('is-open') ? closeDrawer(true) : openDrawer()
    );
    if (closeBtn) closeBtn.addEventListener('click', () => closeDrawer(true));
    backdrop.addEventListener('click', () => closeDrawer(true));
    drawer.addEventListener('click', (ev) => {
      if (ev.target && ev.target.closest && ev.target.closest('a[href]')) {
        closeDrawer(false);
      }
    });

    document.addEventListener('keydown', (ev) => {
      if (drawer.hidden || !drawer.classList.contains('is-open')) return;
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeDrawer(true);
        return;
      }
      if (ev.key === 'Tab') {
        const items = getFocusable();
        if (!items.length) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    });
  }

  function setupSectionFilter() {
    const filterBtns = Array.from(document.querySelectorAll('[data-lang-filter]'));
    const sections = Array.from(document.querySelectorAll('[data-lang-section]'));
    if (!filterBtns.length || !sections.length) return;

    const applyFilter = (mode) => {
      const chosen = mode === 'fa' || mode === 'en' ? mode : 'all';
      filterBtns.forEach((btn) => {
        btn.setAttribute(
          'aria-pressed',
          btn.getAttribute('data-lang-filter') === chosen ? 'true' : 'false'
        );
      });
      sections.forEach((sec) => {
        const lang = sec.getAttribute('data-lang-section');
        if (chosen === 'all' || lang === chosen) {
          sec.classList.remove('is-hidden');
        } else {
          sec.classList.add('is-hidden');
        }
      });
    };

    filterBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        applyFilter(btn.getAttribute('data-lang-filter') || 'all');
      });
    });

    try {
      const params = new URLSearchParams(window.location.search);
      const qFilter = params.get('filter') || params.get('lang');
      if (qFilter === 'fa' || qFilter === 'en') {
        applyFilter(qFilter);
      }
    } catch {}
  }

  function bindGlobalClicks() {
    document.addEventListener('click', (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;

      const langLink = target.closest('.lang-btn[lang]');
      if (langLink) {
        const nextLoc = langLink.getAttribute('lang') === 'fa' ? 'fa' : 'en';
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, nextLoc);
        } catch {}
        return;
      }

      const authLink = target.closest('[data-legal-auth]');
      if (authLink) {
        if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
        ev.preventDefault();
        const activeLocale = document.documentElement?.lang === 'fa' ? 'fa' : 'en';
        try {
          localStorage.setItem(LOCALE_STORAGE_KEY, activeLocale);
          sessionStorage.setItem(AUTH_INTENT_KEY, 'google');
        } catch {}
        const rawHref = authLink.getAttribute('href') || '/dashboard';
        const safePath = rawHref.startsWith('/dashboard') ? rawHref : '/dashboard';
        const sep = safePath.includes('?') ? '&' : '?';
        const hasLang = /[?&](?:lang|locale)=/i.test(safePath);
        window.location.assign(`${safePath}${sep}auth=google${hasLang ? '' : `&lang=${activeLocale}`}`);
      }
    });
  }

  function bootstrap() {
    setupDrawer();
    setupSectionFilter();
    bindGlobalClicks();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
