const CACHE_NAME = 'hidayatul-adfal-app-shell-v1';
const APP_ROOT = '/hidayatul-adfal-school-management-system/';

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_NAME);
    const response = await fetch(APP_ROOT);
    if (!response.ok) throw new Error('The school app shell could not be cached.');
    const html = await response.clone().text();
    await cache.put(APP_ROOT, response);
    await cache.put(APP_ROOT + 'index.html', new Response(html, {
      headers: { 'Content-Type': 'text/html; charset=utf-8' },
    }));
    const assetPaths = [...html.matchAll(/(?:src|href)=["']([^"']*\/assets\/[^"']+)["']/g)]
      .map(match => new URL(match[1], self.location.origin).href);
    await Promise.all(assetPaths.map(async assetUrl => {
      try {
        const asset = await fetch(assetUrl);
        if (asset.ok) await cache.put(assetUrl, asset);
      } catch {
        // A failed optional asset must not prevent the app shell from installing.
      }
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key.startsWith('hidayatul-adfal-') && key !== CACHE_NAME).map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.includes('/rest/v1/') || url.pathname.includes('/auth/v1/') || url.pathname.includes('/functions/v1/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(APP_ROOT + 'index.html', copy));
        }
        return response;
      }).catch(async () => (await caches.match(APP_ROOT + 'index.html')) || (await caches.match(APP_ROOT))
    );
    return;
  }

  if (url.pathname.includes('/assets/')) {
    event.respondWith(
      caches.match(request).then(cached => cached || fetch(request).then(response => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(request, copy));
        }
        return response;
      }))
    );
  }
});
