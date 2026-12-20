/* MatchMind CS2 Workspace SPA Router (v2.0)
 * History API + Lazy ES Module loader preserving in-memory state (Drive tokens & chat).
 */
import { restoreSession } from './auth.js';
import { esc, getLocale, renderEmptyState, renderSkeleton, syncDocumentLocale, t, toast } from './ui.js';

export const ROUTES = [
  {
    pattern: /^\/dashboard\/?$/,
    name: 'dashboard',
    navKey: 'dashboard',
    group: 'personal',
    modulePath: '/js/pages/dashboard.js',
    cssPath: '/css/pages/dashboard.css',
    titleKey: 'nav.dashboard',
    fallbackTitle: 'Dashboard — MatchMind CS2',
  },
  {
    pattern: /^\/upload\/?$/,
    name: 'upload',
    navKey: 'upload',
    group: 'personal',
    modulePath: '/js/pages/upload.js',
    cssPath: '/css/pages/upload.css',
    titleKey: 'nav.upload',
    fallbackTitle: 'Upload Demo — MatchMind CS2',
  },
  {
    pattern: /^\/matches\/([^/]+)\/?$/,
    name: 'match-detail',
    navKey: 'matches',
    group: 'personal',
    paramNames: ['matchId'],
    modulePath: '/js/pages/matches.js',
    cssPath: '/css/pages/matches.css',
    titleKey: 'nav.matches',
    fallbackTitle: 'Match Detail — MatchMind CS2',
  },
  {
    pattern: /^\/matches\/?$/,
    name: 'matches',
    navKey: 'matches',
    group: 'personal',
    modulePath: '/js/pages/matches.js',
    cssPath: '/css/pages/matches.css',
    titleKey: 'nav.matches',
    fallbackTitle: 'Matches — MatchMind CS2',
  },
  {
    pattern: /^\/maps\/?$/,
    name: 'maps',
    navKey: 'maps',
    group: 'personal',
    modulePath: '/js/pages/maps.js',
    cssPath: '/css/pages/maps.css',
    titleKey: 'nav.maps',
    fallbackTitle: 'Maps — MatchMind CS2',
  },
  {
    pattern: /^\/coach\/?$/,
    name: 'coach',
    navKey: 'coach',
    group: 'personal',
    modulePath: '/js/pages/coach.js',
    cssPath: '/css/pages/coach.css',
    titleKey: 'nav.coach',
    fallbackTitle: 'AI Coach — MatchMind CS2',
  },
  {
    pattern: /^\/settings\/?$/,
    name: 'settings',
    navKey: 'settings',
    group: 'personal',
    modulePath: '/js/pages/settings.js',
    cssPath: '/css/pages/settings.css',
    titleKey: 'nav.settings',
    fallbackTitle: 'Settings — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/matches\/?$/,
    name: 'lobby-matches',
    navKey: 'lobby',
    subKey: 'matches',
    group: 'lobby',
    modulePath: '/js/lobby/matches.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Matches — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/series\/?$/,
    name: 'lobby-series',
    navKey: 'lobby',
    subKey: 'series',
    group: 'lobby',
    modulePath: '/js/lobby/series.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Series — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/draft\/?$/,
    name: 'lobby-draft',
    navKey: 'lobby',
    subKey: 'draft',
    group: 'lobby',
    modulePath: '/js/lobby/draft.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Draft — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/balancer\/?$/,
    name: 'lobby-balancer',
    navKey: 'lobby',
    subKey: 'balancer',
    group: 'lobby',
    modulePath: '/js/lobby/balancer.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Balancer — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/players\/([^/]+)\/?$/,
    name: 'lobby-player-profile',
    navKey: 'lobby',
    subKey: 'players',
    group: 'lobby',
    paramNames: ['playerId'],
    modulePath: '/js/lobby/players.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Player Profile — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/players\/?$/,
    name: 'lobby-players',
    navKey: 'lobby',
    subKey: 'players',
    group: 'lobby',
    modulePath: '/js/lobby/players.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Players — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/medals\/?$/,
    name: 'lobby-medals',
    navKey: 'lobby',
    subKey: 'medals',
    group: 'lobby',
    modulePath: '/js/lobby/medals.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Medals — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/teams\/?$/,
    name: 'lobby-teams',
    navKey: 'lobby',
    subKey: 'teams',
    group: 'lobby',
    modulePath: '/js/lobby/teams.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Teams — MatchMind CS2',
  },
  {
    pattern: /^\/lobby\/?$/,
    name: 'lobby',
    navKey: 'lobby',
    subKey: 'overview',
    group: 'lobby',
    modulePath: '/js/lobby/matches.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Showcase — MatchMind CS2',
  },
];

export function resolveRoute(rawPath) {
  const input = String(rawPath || '/dashboard').trim() || '/dashboard';
  let pathname = input;
  let search = '';
  try {
    const u = new URL(input, 'http://localhost');
    pathname = u.pathname;
    search = u.search;
  } catch {
    const qIdx = input.indexOf('?');
    if (qIdx >= 0) {
      pathname = input.slice(0, qIdx) || '/dashboard';
      search = input.slice(qIdx);
    }
  }

  for (const def of ROUTES) {
    const m = pathname.match(def.pattern);
    if (!m) continue;
    const params = {};
    if (Array.isArray(def.paramNames)) {
      def.paramNames.forEach((key, idx) => {
        params[key] = decodeURIComponent(m[idx + 1] || '');
      });
    }
    const query = {};
    try {
      const sp = new URLSearchParams(search);
      sp.forEach((v, k) => {
        query[k] = v;
      });
    } catch {}
    return {
      route: def,
      pathname,
      search,
      fullPath: `${pathname}${search}`,
      params,
      query,
    };
  }
  return null;
}

const DEFAULT_IMPORTER = (specifier) => import(/* @vite-ignore */ specifier);

export function createRouter({
  importer = DEFAULT_IMPORTER,
  mainEl = null,
  onRouteChange = null,
} = {}) {
  const loadedModules = new Map();
  const routeListeners = new Set();
  if (typeof onRouteChange === 'function') routeListeners.add(onRouteChange);

  let currentView = null;
  let currentMatch = null;
  let navSeq = 0;
  let shellHeaderCtrl = null;
  let shellChatCtrl = null;
  const sessionState = new Map();

  function getMainElement() {
    if (mainEl) return mainEl;
    return typeof document !== 'undefined' ? document.getElementById('app-main') : null;
  }

  function swapPageCss(cssPath) {
    if (typeof document === 'undefined') return;
    const link = document.getElementById('app-page-css');
    if (!link) return;
    const nextHref = String(cssPath || '');
    if (link.getAttribute('href') === nextHref) return;
    link.setAttribute('href', nextHref);
  }

  function syncNavActiveState(match) {
    if (typeof document === 'undefined' || !match) return;
    const navKey = match.route.navKey;
    document.querySelectorAll('[data-nav-key]').forEach((el) => {
      const active = el.getAttribute('data-nav-key') === navKey;
      el.classList.toggle('is-active', active);
      if (active) el.setAttribute('aria-current', 'page');
      else el.removeAttribute('aria-current');
    });
  }

  function syncHeaderLocaleButtons(locale) {
    if (typeof document === 'undefined') return;
    document.querySelectorAll('[data-app-locale]').forEach((btn) => {
      const active = btn.getAttribute('data-app-locale') === locale;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function syncTitle(match) {
    if (typeof document === 'undefined' || !match) return;
    const localized = match.route.titleKey ? t(match.route.titleKey, {}, '') : '';
    document.title =
      localized && localized !== match.route.titleKey
        ? `${localized} — MatchMind CS2`
        : match.route.fallbackTitle;
  }

  function emitRoute(match) {
    for (const cb of routeListeners) {
      try {
        cb(match);
      } catch {}
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof window.CustomEvent === 'function') {
      try {
        window.dispatchEvent(new window.CustomEvent('cs2:routechange', { detail: match }));
      } catch {}
    }
  }

  async function tryInitHeaderComponent(ctx) {
    if (shellHeaderCtrl) {
      if (typeof shellHeaderCtrl.update === 'function') shellHeaderCtrl.update(ctx);
      return;
    }
    try {
      const mod = await importer('/js/components/header.js');
      if (mod && typeof mod.mountHeader === 'function') {
        shellHeaderCtrl = mod.mountHeader(ctx);
      }
    } catch {
      // Action 3.1.3 mounts /js/components/header.js; static placeholder header stays active meanwhile
    }
  }

  async function tryInitChatWidget(ctx) {
    if (shellChatCtrl) {
      if (typeof shellChatCtrl.update === 'function') shellChatCtrl.update(ctx);
      return;
    }
    try {
      const mod = await importer('/js/components/chat-widget.js');
      if (mod && typeof mod.mountChatWidget === 'function') {
        shellChatCtrl = mod.mountChatWidget(ctx);
      }
    } catch {
      // Floating chat widget loads lazily in workspace shell without blocking route rendering
    }
  }

  async function navigate(rawPath, { replace = false, push = true } = {}) {
    const resolved = resolveRoute(rawPath) || resolveRoute('/dashboard');
    if (!resolved) return null;

    const seq = ++navSeq;
    const target = getMainElement();

    if (typeof window !== 'undefined' && window.history) {
      try {
        if (replace) {
          window.history.replaceState({ path: resolved.fullPath }, '', resolved.fullPath);
        } else if (push && `${window.location?.pathname || ''}${window.location?.search || ''}` !== resolved.fullPath) {
          window.history.pushState({ path: resolved.fullPath }, '', resolved.fullPath);
        }
      } catch {}
    }

    syncNavActiveState(resolved);
    syncTitle(resolved);
    swapPageCss(resolved.route.cssPath);

    if (currentView && typeof currentView.unmount === 'function') {
      try {
        currentView.unmount();
      } catch {}
      currentView = null;
    }

    if (target) {
      const preset = resolved.route.name === 'dashboard' ? 'dashboard' : resolved.route.paramNames ? 'detail' : 'cards';
      target.innerHTML = renderSkeleton(preset, 3);
    }

    const ctx = {
      ...resolved,
      container: target,
      router: api,
      state: sessionState,
    };

    void tryInitHeaderComponent(ctx);
    void tryInitChatWidget(ctx);

    let mod = loadedModules.get(resolved.route.modulePath);
    if (!mod) {
      try {
        mod = await importer(resolved.route.modulePath);
        loadedModules.set(resolved.route.modulePath, mod);
      } catch (err) {
        if (seq !== navSeq) return resolved;
        if (target) {
          const isFa = getLocale() === 'fa';
          target.innerHTML = renderEmptyState({
            title: resolved.route.fallbackTitle,
            description: isFa
              ? `مسیر ${resolved.pathname} آمادهٔ بارگذاری است؛ ماژول صفحه هنوز بارگذاری نشد.`
              : `Workspace route ${resolved.pathname} is active (${err?.message || 'module unavailable'}).`,
            ctaLabel: isFa ? 'تلاش مجدد' : 'Retry',
            ctaAction: 'router-retry',
          });
        }
        currentMatch = resolved;
        emitRoute(resolved);
        return resolved;
      }
    }

    if (seq !== navSeq) return resolved;

    const mountFn =
      typeof mod?.mount === 'function'
        ? mod.mount
        : typeof mod?.default === 'function'
          ? mod.default
          : null;

    if (mountFn) {
      try {
        const isContainerFirstMount =
          resolved.route.modulePath === '/js/pages/settings.js' ||
          resolved.route.modulePath.startsWith('/js/lobby/');
        const rawHandle = isContainerFirstMount
          ? await mountFn(target, {
              ...ctx,
              route: {
                ...ctx.route,
                params: ctx.params,
                query: ctx.query,
              },
            })
          : await mountFn(ctx);
        const viewHandle =
          typeof rawHandle === 'function' ? { unmount: rawHandle } : rawHandle || null;
        if (seq !== navSeq) {
          if (viewHandle && typeof viewHandle.unmount === 'function') viewHandle.unmount();
          return resolved;
        }
        currentView = viewHandle;
      } catch (err) {
        if (seq !== navSeq) return resolved;
        toast(err?.message || 'Failed to render route', 'danger');
        if (target) {
          target.innerHTML = renderEmptyState({
            title: resolved.route.fallbackTitle,
            description: esc(err?.message || 'Failed to load workspace view.'),
            ctaLabel: getLocale() === 'fa' ? 'تلاش مجدد' : 'Retry',
            ctaAction: 'router-retry',
          });
        }
      }
    }

    currentMatch = resolved;
    emitRoute(resolved);
    return resolved;
  }

  function bindEvents() {
    if (typeof document === 'undefined' || typeof window === 'undefined') return () => {};

    const onClick = (ev) => {
      const target = ev.target;
      if (!target || !target.closest) return;

      const localeBtn = target.closest('[data-app-locale]');
      if (localeBtn) {
        const nextLoc = localeBtn.getAttribute('data-app-locale') === 'fa' ? 'fa' : 'en';
        syncDocumentLocale(nextLoc);
        syncHeaderLocaleButtons(nextLoc);
        if (currentMatch) {
          void navigate(currentMatch.fullPath, { replace: true, push: false });
        }
        return;
      }

      const retryBtn = target.closest('[data-action="router-retry"]');
      if (retryBtn && currentMatch) {
        loadedModules.delete(currentMatch.route.modulePath);
        void navigate(currentMatch.fullPath, { replace: true, push: false });
        return;
      }

      if (ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey || ev.button !== 0) return;
      const anchor = target.closest('a[href]');
      if (!anchor) return;
      if (anchor.hasAttribute('download') || anchor.getAttribute('target') === '_blank') return;

      const href = anchor.getAttribute('href') || '';
      if (!href || href.startsWith('#') || /^[a-z]+:/i.test(href)) return;

      const matched = resolveRoute(href);
      if (!matched) return;

      ev.preventDefault();
      void navigate(matched.fullPath);
    };

    const onPopState = () => {
      const next = `${window.location?.pathname || '/dashboard'}${window.location?.search || ''}`;
      void navigate(next, { replace: false, push: false });
    };

    document.addEventListener('click', onClick);
    window.addEventListener('popstate', onPopState);

    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', onPopState);
    };
  }

  const api = {
    navigate,
    resolveRoute,
    bindEvents,
    getState: (k) => (k ? sessionState.get(k) : sessionState),
    setState: (k, v) => {
      sessionState.set(k, v);
      return v;
    },
    getCurrentRoute: () => currentMatch,
    onRouteChange: (cb) => {
      if (typeof cb !== 'function') return () => {};
      routeListeners.add(cb);
      return () => routeListeners.delete(cb);
    },
    destroy: () => {
      if (currentView && typeof currentView.unmount === 'function') {
        try {
          currentView.unmount();
        } catch {}
        currentView = null;
      }
      loadedModules.clear();
      routeListeners.clear();
    },
  };

  return api;
}

let unbindGlobalRouter = null;

function bootstrapBrowserWorkspace() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!document.getElementById('app-main')) return;

  if (window.CS2I18n?.init) {
    const info = window.CS2I18n.init({ location: window.location, navigator: window.navigator });
    syncDocumentLocale(info?.locale || getLocale());
  }

  const router = createRouter();
  window.CS2Router = router;
  if (unbindGlobalRouter) unbindGlobalRouter();
  unbindGlobalRouter = router.bindEvents();

  const currentLoc = getLocale();
  document.querySelectorAll('[data-app-locale]').forEach((btn) => {
    const active = btn.getAttribute('data-app-locale') === currentLoc;
    btn.classList.toggle('is-active', active);
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
  });

  const initialPath = `${window.location?.pathname || '/dashboard'}${window.location?.search || ''}`;
  void restoreSession().catch(() => {});
  void router.navigate(initialPath, { replace: true, push: false });
}

if (typeof document !== 'undefined' && document.getElementById('app-main')) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapBrowserWorkspace);
  } else {
    bootstrapBrowserWorkspace();
  }
}
