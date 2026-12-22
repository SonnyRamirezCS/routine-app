// Saves the whole app on the phone so it opens with no signal. The version changes on every update.
const V = 'glass-skin-a63c9e5472', FILES = ["./", "app.js", "icon-180.png", "icon-192.png", "icon-512.png", "index.html", "instrument-sans.woff2", "manifest.webmanifest", "offline.js", "saira.woff2"];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x.startsWith('glass-skin-') && x !== V).map(x => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.open(V).then(c => c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true })).then(r => r || fetch(e.request)));
});
