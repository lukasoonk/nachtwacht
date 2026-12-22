// Eerst het netwerk, anders de bewaarde versie: de app werkt ook zonder internet.
const NAME = 'nachtwacht-5', FILES = ['./', 'style.css', 'icon.svg', 'manifest.webmanifest', ...['app', 'band', 'charts', 'insight', 'live', 'views', 'metrics', 'native', 'protocol', 'sim', 'store'].map(f => `js/${f}.js`)];
self.addEventListener('install', e => e.waitUntil(caches.open(NAME).then(c => c.addAll(FILES))));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== NAME).map(x => caches.delete(x))))));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(NAME).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true })));
});
