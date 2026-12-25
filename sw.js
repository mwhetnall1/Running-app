/* Network first, and past the browser's own cache (GitHub Pages allows it 10 minutes), so updates show on the next load. The saved copy is used offline. */
const CACHE = 'tuned-v6', FILES = ['./', 'css/app.css', 'js/engine.js', 'js/health.js', 'js/checks.js', 'js/importers.js', 'js/store.js', 'js/config.js', 'js/account.js', 'lib/firebase.js', 'js/tour.js', 'js/app.js', 'manifest.webmanifest', 'icon.svg', 'icon-180.png'];
self.addEventListener('install', e => e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => /^(lane-one|tuned)-/.test(k) && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(fetch(e.request, { cache: 'no-cache' }).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || Response.error())));
});
