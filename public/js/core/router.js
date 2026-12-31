/* MatchMind CS2 Workspace SPA Router (v2.0)
 * History API + Lazy ES Module loader preserving in-memory state (Drive tokens & chat).
 */
import { restoreSession } from './auth.js';
import { esc, getLocale, renderEmptyState, renderSkeleton, scrollToPageTopInstant, syncDocumentLocale, t, toast } from './ui.js';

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
    pattern: /^\/lineups\/?$/,
    name: 'lineups',
    navKey: 'lineups',
    group: 'personal',
    modulePath: '/js/pages/lineups.js',
    cssPath: '/css/pages/lineups.css',
    titleKey: 'nav.lineups',
    fallbackTitle: 'Strat Board — MatchMind CS2',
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
    pattern: /^\/lobby\/strats\/?$/,
    name: 'lobby-strats',
    navKey: 'lobby',
    subKey: 'strats',
    group: 'lobby',
    modulePath: '/js/lobby/strats.js',
    cssPath: '/css/pages/lobby.css',
    fallbackTitle: '5v5 Club Strats — MatchMind CS2',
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

  function setMainLoadingState(target, loading) {
    if (target) {
      target.classList.toggle('is-route-loading', Boolean(loading));
      if (loading) target.setAttribute('aria-busy', 'true');
      else target.removeAttribute('aria-busy');
    }
    if (typeof document !== 'undefined' && document.body) {
      document.body.classList.toggle('is-app-loading', Boolean(loading));
    }
  }

  const cssLoadPromises = new Map();

  function ensurePageCss(cssPath) {
    if (typeof document === 'undefined') return Promise.resolve();
    const nextHref = String(cssPath || '').trim();
    if (!nextHref) return Promise.resolve();

    const existingPromise = cssLoadPromises.get(nextHref);
    if (existingPromise) return existingPromise;

    const head = document.head || document.getElementsByTagName('head')[0];
    if (!head) return Promise.resolve();

    // Reuse any already-injected stylesheet link (including #app-page-css).
    const already = head.querySelector(`link[rel="stylesheet"][data-route-css="${nextHref}"], link#app-page-css[href="${nextHref}"]`);
    if (already && already.sheet) {
      const done = Promise.resolve();
      cssLoadPromises.set(nextHref, done);
      return done;
    }

    const link = already || document.createElement('link');
    if (!already) {
      link.rel = 'stylesheet';
      link.href = nextHref;
      link.setAttribute('data-route-css', nextHref);
    }

    const p = new Promise((resolve) => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(finish, 1200);
      link.addEventListener('load', finish, { once: true });
      link.addEventListener('error', finish, { once: true });
      if (!already) head.appendChild(link);
      if (link.sheet) finish();
    });

    cssLoadPromises.set(nextHref, p);
    return p;
  }

  function prefetchRoute(rawHref) {
    const matched = resolveRoute(rawHref);
    if (!matched) return;
    if (matched.route.cssPath) void ensurePageCss(matched.route.cssPath);
    if (matched.route.modulePath && !loadedModules.has(matched.route.modulePath)) {
      importer(matched.route.modulePath)
        .then((mod) => {
          if (mod) loadedModules.set(matched.route.modulePath, mod);
        })
        .catch(() => {});
    }
  }

  function idlePreloadCoreCss() {
    if (typeof window === 'undefined') return;
    const coreCss = [
      '/css/pages/dashboard.css',
      '/css/pages/matches.css',
      '/css/pages/maps.css',
      '/css/pages/lineups.css',
      '/css/pages/coach.css',
      '/css/pages/upload.css',
      '/css/pages/settings.css',
    ];
    const run = () => {
      for (const href of coreCss) {
        void ensurePageCss(href);
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      window.requestIdleCallback(run, { timeout: 1500 });
    } else {
      setTimeout(run, 800);
    }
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

  async function navigate(rawPath, { replace = false, push = true, preserveScroll = false } = {}) {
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

    const shouldResetScroll = !preserveScroll && !(typeof window !== 'undefined' && window.__CS2TourActive);
    if (shouldResetScroll) {
      scrollToPageTopInstant();
    }

    setMainLoadingState(target, true);

    const cssReady = ensurePageCss(resolved.route.cssPath);
    const modPromise = loadedModules.has(resolved.route.modulePath)
      ? Promise.resolve(loadedModules.get(resolved.route.modulePath))
      : importer(resolved.route.modulePath).then((loaded) => {
          loadedModules.set(resolved.route.modulePath, loaded);
          return loaded;
        });

    const ctx = {
      ...resolved,
      container: target,
      router: api,
      state: sessionState,
    };

    void tryInitHeaderComponent(ctx);
    void tryInitChatWidget(ctx);

    let mod = null;
    let loadErr = null;
    try {
      const [, loadedMod] = await Promise.all([cssReady, modPromise]);
      mod = loadedMod;
    } catch (err) {
      loadErr = err;
      await cssReady;
    }

    if (seq !== navSeq) return resolved;

    if (currentView && typeof currentView.unmount === 'function') {
      try {
        currentView.unmount();
      } catch {}
      currentView = null;
    }

    if (loadErr || !mod) {
      if (target) {
        const isFa = getLocale() === 'fa';
        target.innerHTML = renderEmptyState({
          title: resolved.route.fallbackTitle,
          description: isFa
            ? `مسیر ${resolved.pathname} آمادهٔ بارگذاری است؛ ماژول صفحه هنوز بارگذاری نشد.`
            : `Workspace route ${resolved.pathname} is active (${loadErr?.message || 'module unavailable'}).`,
          ctaLabel: isFa ? 'تلاش مجدد' : 'Retry',
          ctaAction: 'router-retry',
        });
        setMainLoadingState(target, false);
      }
      currentMatch = resolved;
      emitRoute(resolved);
      return resolved;
    }

    if (target) {
      const preset = resolved.route.name === 'dashboard' ? 'dashboard' : resolved.route.paramNames ? 'detail' : 'cards';
      target.innerHTML = renderSkeleton(preset, 3);
    }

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

    if (seq === navSeq) {
      setMainLoadingState(target, false);
    }

    if (shouldResetScroll && seq === navSeq) {
      scrollToPageTopInstant();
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
          const livePath = `${window.location?.pathname || ''}${window.location?.search || ''}`;
          void navigate(livePath || currentMatch.fullPath, { replace: true, push: false });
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

    const onPrefetch = (ev) => {
      const anchor = ev.target?.closest?.('a[href]');
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      if (!href || href.startsWith('#') || /^[a-z]+:/i.test(href)) return;
      prefetchRoute(href);
    };

    document.addEventListener('click', onClick);
    document.addEventListener('pointerenter', onPrefetch, true);
    document.addEventListener('focusin', onPrefetch);
    window.addEventListener('popstate', onPopState);
    idlePreloadCoreCss();

    return () => {
      document.removeEventListener('click', onClick);
      document.removeEventListener('pointerenter', onPrefetch, true);
      document.removeEventListener('focusin', onPrefetch);
      window.removeEventListener('popstate', onPopState);
    };
  }

  const api = {
    navigate,
    prefetchRoute,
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
  document.body?.classList?.add('is-app-loading');
  const mainStart = document.getElementById('app-main');
  if (mainStart) {
    mainStart.classList.add('is-route-loading');
    mainStart.setAttribute('aria-busy', 'true');
  }
  const sessionReady = Promise.race([
    restoreSession().catch(() => false),
    new Promise((resolve) => setTimeout(resolve, 1500)),
  ]);
  void sessionReady.then(() => router.navigate(initialPath, { replace: true, push: false }));
}

if (typeof document !== 'undefined' && document.getElementById('app-main')) {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrapBrowserWorkspace);
  } else {
    bootstrapBrowserWorkspace();
  }
}
