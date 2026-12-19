// Service worker: la app abre sin internet. Archivos de la app: se sirven del caché y se renuevan en segundo plano.
// Datos (portfolio.json): primero la red, si no hay conexión, la última copia guardada.
const CACHE = "frente-buffett-v6";
const SHELL = ["./", "index.html", "css/styles.css", "js/app.js", "js/sim.js", "vendor/chart.umd.min.js", "manifest.webmanifest", "icons/icon-192.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  if (url.pathname.endsWith("data/portfolio.json")) {
    e.respondWith(fetch(e.request).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put("data/portfolio.json", copy)); return r; })
      .catch(() => caches.match("data/portfolio.json")));
    return;
  }
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then(hit => {
    const net = fetch(e.request).then(r => { if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); } return r; }).catch(() => hit);
    return hit || net;
  }));
});
