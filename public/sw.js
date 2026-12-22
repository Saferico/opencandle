// Lets the browser install OpenCandle as an app and open its window without a
// network. Network first for the app's own files, so an update is never hidden
// behind a stale copy; the cache is only the fallback. Market data (/api/...)
// is never cached: a stale price is worse than no price.
const CACHE = 'opencandle-v0.5.0';
const SHELL = [
  '/',
  '/index.html',
  '/style.css',
  '/favicon.svg',
  '/manifest.webmanifest',
  '/app.js',
  '/chart.js',
  '/data.js',
  '/i18n.js',
  '/indicators.js',
  '/paper.js',
  '/scripts.js',
  '/backtest.js',
  '/screener.js',
  '/workspace.js',
  '/sandbox.js',
  '/script-worker.js',
  '/patterns.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request).then((hit) => hit || caches.match('/index.html'))),
  );
});
