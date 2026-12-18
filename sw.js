const CACHE = 'speak-shell-v2';
const SHELL = ['./', './index.html', './app.js', './scoring.js', './content.json', './manifest.webmanifest',
  './vendor/transformers.min.js', './vendor/ort-wasm-simd-threaded.asyncify.mjs', './vendor/ort-wasm-simd-threaded.asyncify.wasm'];
self.addEventListener('install', (e) => { e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL))); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k))))); self.clients.claim(); });
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.origin !== location.origin || e.request.method !== 'GET') return;
  // network first so updates arrive; cache as offline fallback
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; })
    .catch(() => caches.match(e.request)));
});
