const CACHE_NAME = 'cs2-lobby-pwa-v218';
const CORE_ASSETS = [
  '/',
  '/fa',
  '/about',
  '/privacy',
  '/manifest.webmanifest',
  '/i18n/i18n.js',
  '/radar-map.js',
  '/personal-map-advice.js',
  '/firebase-client.js',
  '/sample/mirage-sample.json',
  '/data/lineups/index.json',
  '/data/lineups/ancient.json',
  '/data/lineups/anubis.json',
  '/data/lineups/dust2.json',
  '/data/lineups/inferno.json',
  '/data/lineups/mirage.json',
  '/data/lineups/nuke.json',
  '/data/lineups/overpass.json',
  '/data/lineups/train.json',
  '/data/lineups/vertigo.json',
  '/css/tokens.css',
  '/css/base.css',
  '/css/shell.css',
  '/css/tour.css',
  '/css/landing.css',
  '/css/pages/coach.css',
  '/css/pages/dashboard.css',
  '/css/pages/legal.css',
  '/css/pages/lineups.css',
  '/css/pages/lobby.css',
  '/css/pages/maps.css',
  '/css/pages/matches.css',
  '/css/pages/sample.css',
  '/css/pages/settings.css',
  '/css/pages/upload.css',
  '/js/landing.js',
  '/js/admin/admin-app.js',
  '/js/core/api.js',
  '/js/core/auth.js',
  '/js/core/coach-scene-context.js',
  '/js/core/drive.js',
  '/js/core/drive/drive-auth.js',
  '/js/core/drive/drive-fs.js',
  '/js/core/drive/drive-index.js',
  '/js/core/maps-meta.js',
  '/js/core/router.js',
  '/js/core/state.js',
  '/js/core/ui.js',
  '/js/pages/coach.js',
  '/js/pages/dashboard.js',
  '/js/pages/legal.js',
  '/js/pages/lineups.js',
  '/js/pages/maps.js',
  '/js/pages/matches.js',
  '/js/pages/matches/matches-audit.js',
  '/js/pages/matches/matches-data.js',
  '/js/pages/matches/matches-views.js',
  '/js/pages/sample.js',
  '/js/pages/settings.js',
  '/js/pages/settings/settings-tabs.js',
  '/js/pages/upload.js',
  '/js/lobby/balancer.js',
  '/js/lobby/banner.js',
  '/js/lobby/draft.js',
  '/js/lobby/matches.js',
  '/js/lobby/medals.js',
  '/js/lobby/players.js',
  '/js/lobby/series.js',
  '/js/lobby/strats.js',
  '/js/lobby/teams.js',
  '/js/components/header.js',
  '/js/components/date-picker.js',
  '/js/components/goal-card.js',
  '/js/components/todo-card.js',
  '/js/components/hitbox-svg.js',
  '/js/components/trend-chart.js',
  '/js/components/swing-chart.js',
  '/js/components/quota-bar.js',
  '/js/components/strat-board.js',
  '/js/components/strat-board-state.js',
  '/js/components/onboarding-modal.js',
  '/js/components/workspace-tour.js',
  '/js/components/chat-widget.js',
  '/js/components/coach-actions.js',
  '/js/components/auto-sync-bar.js',
  '/js/components/lobby-health-card.js',
  '/js/components/share-card-export.js',
  '/js/components/opponent-scouting.js',
  '/js/components/weekly-practice-plan.js',
  '/assets/radars/svg/de_ancient.svg',
  '/assets/radars/svg/de_anubis.svg',
  '/assets/radars/svg/de_dust2.svg',
  '/assets/radars/svg/de_inferno.svg',
  '/assets/radars/svg/de_mirage.svg',
  '/assets/radars/svg/de_nuke.svg',
  '/assets/seo/brand-logo-128.webp',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
];

const PUBLIC_NAV_ROUTES = new Set([
  '/',
  '/fa',
  '/cs2-demo-analyzer',
  '/fa/cs2-demo-analyzer',
  '/cs2-radar-heatmap',
  '/fa/cs2-radar-heatmap',
  '/cs2-rank-benchmarks',
  '/fa/cs2-rank-benchmarks',
  '/cs2-2d-replay',
  '/fa/cs2-2d-replay',
  '/cs2-ai-coach',
  '/fa/cs2-ai-coach',
  '/cs2-aim-mechanics',
  '/fa/cs2-aim-mechanics',
  '/about',
  '/fa/about',
  '/privacy',
  '/fa/privacy',
  '/sample',
]);

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/')) return;
  if (url.pathname === '/admin' || url.pathname.startsWith('/admin/')) return;
  if (url.pathname.startsWith('/js/admin/') || url.pathname === '/css/pages/admin.css') return;
  if (url.pathname === '/sw.js') return;

  if (request.mode === 'navigate') {
    const isPwaLaunch = url.searchParams.has('pwa');
    const isPublicRoute = PUBLIC_NAV_ROUTES.has(url.pathname) && !isPwaLaunch;
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (isPublicRoute && response && response.ok && !response.redirected) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(url.pathname, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(isPublicRoute ? url.pathname : '/'))
    );
    return;
  }

  // Network-first for modular JS/CSS/i18n so deployments apply immediately while keeping offline fallback.
  if (
    url.pathname.startsWith('/css/') ||
    url.pathname.startsWith('/js/') ||
    url.pathname.startsWith('/i18n/') ||
    url.pathname === '/radar-map.js' ||
    url.pathname === '/personal-map-advice.js' ||
    url.pathname === '/firebase-client.js'
  ) {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(request))
    );
    return;
  }

  // Stale-while-revalidate for static images, icons, manifest, SEO assets, and curated lineups.
  if (
    /\.(?:png|jpg|jpeg|webp|ico|webmanifest|svg)$/i.test(url.pathname) ||
    url.pathname.startsWith('/assets/') ||
    url.pathname.startsWith('/data/lineups/')
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(CACHE_NAME).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);
        return cached || networkFetch;
      })
    );
  }
});
