/* CS2 Coach Public Landing Interactions (v2.0)
 * Ultra-lightweight (<3 KB gzip): Mobile drawer, locale persistence,
 * and safe Google Sign-In intent handoff to /dashboard. Zero Firebase/Lobby/Admin.
 */
(() => {
  'use strict';

  const LOCALE_STORAGE_KEY = 'cs2_locale_v1';
  const AUTH_INTENT_KEY = 'cs2_auth_intent';
  const SIGNED_IN_HINT_KEY = 'cs2_signed_in_hint_v1';

  const isStandalonePwa = (() => {
    try {
      const mql = (q) => Boolean(window.matchMedia && window.matchMedia(q).matches);
      if (mql('(display-mode: standalone)') || mql('(display-mode: fullscreen)') || mql('(display-mode: minimal-ui)')) {
        return true;
      }
      if (window.navigator && window.navigator.standalone === true) return true;
      return /[?&]pwa=1(?:&|$)/.test(window.location.search || '');
    } catch {
      return false;
    }
  })();

  if (isStandalonePwa) {
    const activeLocale = document.documentElement?.lang === 'fa' ? 'fa' : 'en';
    const targetUrl = activeLocale === 'fa' ? '/dashboard?lang=fa' : '/dashboard';
    fetch('/api/player/me', {
      method: 'GET',
      credentials: 'same-origin',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.player && !data.player.mustChangePassword) {
          try {
            localStorage.setItem(SIGNED_IN_HINT_KEY, '1');
          } catch {}
          window.location.replace(targetUrl);
        } else {
          try {
            localStorage.removeItem(SIGNED_IN_HINT_KEY);
          } catch {}
        }
      })
      .catch(() => {});
  }

  const drawer = document.getElementById('landing-drawer');
  const backdrop = document.getElementById('landing-drawer-backdrop');
  const openBtn = document.querySelector('[data-drawer-open]');
  const closeBtn = document.querySelector('[data-drawer-close]');
  let closeTimer = null;
  let lastTrigger = null;

  function getFocusableInDrawer() {
    if (!drawer) return [];
    return Array.from(
      drawer.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
    );
  }

  function openDrawer(triggerEl) {
    if (!drawer || !backdrop) return;
    if (closeTimer) {
      clearTimeout(closeTimer);
      closeTimer = null;
    }
    lastTrigger = triggerEl || openBtn || null;
    backdrop.hidden = false;
    drawer.hidden = false;
    drawer.setAttribute('aria-hidden', 'false');
    if (openBtn) openBtn.setAttribute('aria-expanded', 'true');

    requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
      drawer.classList.add('is-open');
      if (closeBtn) closeBtn.focus();
    });
  }

  function closeDrawer(restoreFocus = true) {
    if (!drawer || !backdrop || drawer.hidden) return;
    backdrop.classList.remove('is-open');
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    if (openBtn) openBtn.setAttribute('aria-expanded', 'false');

    closeTimer = setTimeout(() => {
      backdrop.hidden = true;
      drawer.hidden = true;
      closeTimer = null;
    }, 210);

    if (restoreFocus && lastTrigger && typeof lastTrigger.focus === 'function') {
      lastTrigger.focus();
    }
  }

  if (openBtn && drawer && backdrop) {
    openBtn.addEventListener('click', () => {
      if (drawer.classList.contains('is-open')) {
        closeDrawer(true);
      } else {
        openDrawer(openBtn);
      }
    });

    if (closeBtn) {
      closeBtn.addEventListener('click', () => closeDrawer(true));
    }

    backdrop.addEventListener('click', () => closeDrawer(true));

    drawer.addEventListener('click', (ev) => {
      const target = ev.target && ev.target.closest ? ev.target.closest('a[href]') : null;
      if (target) {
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
        const items = getFocusableInDrawer();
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

  // Persist explicit EN / FA language switch before following static URL (/ or /fa)
  document.addEventListener('click', (ev) => {
    const langLink = ev.target && ev.target.closest ? ev.target.closest('.lang-btn[lang]') : null;
    if (langLink) {
      const nextLocale = langLink.getAttribute('lang') === 'fa' ? 'fa' : 'en';
      try {
        localStorage.setItem(LOCALE_STORAGE_KEY, nextLocale);
      } catch {}
      return;
    }

    // Safe Google Sign-In handoff to workspace /dashboard without loading Firebase SDK on landing
    const authLink = ev.target && ev.target.closest ? ev.target.closest('[data-landing-auth]') : null;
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
})();
