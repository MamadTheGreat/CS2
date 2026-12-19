const CACHE_NAME = 'cs2-lobby-pwa-v21';
const CORE_ASSETS = [
  '/',
  '/manifest.webmanifest',
  '/i18n/i18n.js',
  '/radar-map.js',
  '/personal-map-advice.js',
  '/firebase-client.js',
  '/sample/mirage-sample.json',
  '/privacy',
  '/about',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
  '/pwa-maskable-512x512.png',
  '/apple-touch-icon.png',
  '/favicon.ico',
  '/assets/aistudio/web_logo_3d148028.webp',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.allSettled(CORE_ASSETS.map((url) => cache.add(url)))
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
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

  if (request.mode === 'navigate') {
    const cacheTarget = (url.pathname === '/privacy' || url.pathname === '/about') ? url.pathname : '/';
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(cacheTarget, copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match(cacheTarget))
    );
    return;
  }

  if (/\.(?:png|jpg|jpeg|webp|ico|webmanifest|svg)$/i.test(url.pathname) || url.pathname.startsWith('/assets/') || url.pathname.startsWith('/i18n/')) {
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
