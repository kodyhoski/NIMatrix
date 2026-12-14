// NIMatrix Web - offline cache. Bump VERSION whenever any file changes.
const VERSION = 'nimx-v2';
const FILES = ['./', 'index.html', 'app.js', 'params.js', 'engine.js', 'nimatrix.wasm', 'manifest.webmanifest',
  'icon-192.png', 'icon-512.png', 'apple-touch-icon.png',
  'fonts/JetBrainsMono-Regular.woff2', 'fonts/JetBrainsMono-Bold.woff2', 'fonts/Audiowide-Regular.ttf'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES)).then(() => self.skipWaiting())); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(r => r || fetch(e.request)));
});
