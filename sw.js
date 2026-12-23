// Levert de bewaarde versie: direct open, ook zonder internet. js/update.js haalt nieuwe versies op en zet ze in één keer klaar.
const META = 'nachtwacht-meta';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => { for (const k of await caches.keys()) if (/^nachtwacht-\d+$/.test(k)) await caches.delete(k); await self.clients.claim(); })()));
self.addEventListener('fetch', e => {
  const r = e.request, page = r.mode === 'navigate', home = self.registration.scope, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin || !page && ['no-cache', 'no-store', 'reload'].includes(r.cache)) return;
  if (page && u.origin + u.pathname !== home && u.pathname !== new URL('index.html', home).pathname) return;
  e.respondWith((async () => {
    const name = await (await caches.match(home + 'huidig', { cacheName: META }))?.text(), hit = name && await caches.match(page ? home : r, { cacheName: name, ignoreSearch: true });
    return hit || fetch(r);
  })());
});
