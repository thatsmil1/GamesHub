const CACHE_NAME = 'gameshub-pwa-v25';
const SHELL_ASSETS = [
  '/mobile.html',
  '/tailwind.css',
  '/preview-shim.js',
  '/shared/platforms.js',
  '/shared/price-chart.js',
  '/mobile.js',
  '/manifest.json',
  '/assets/icon.png'
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(SHELL_ASSETS).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  let u;
  try { u = new URL(event.request.url); } catch { return; }

  // Never cache SSE event streams or live RPC endpoints
  if (u.pathname.startsWith('/api/')) {
    event.respondWith(fetch(event.request));
    return;
  }

  // Same-origin shell & local cover assets: network-first with cache fallback so PC edits show instantly
  if (u.origin === self.location.origin) {
    event.respondWith(
      fetch(event.request)
        .then(res => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy)).catch(() => {});
          }
          return res;
        })
        .catch(() => caches.match(event.request).then(hit => hit || (u.pathname === '/mobile.html' ? caches.match('/mobile.html') : undefined)))
    );
  }
});
