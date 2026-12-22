// Service worker de Compuesto: la app abre sin internet.
// Estrategia: primero la red (siempre la versión más nueva); sin conexión, la última copia guardada.
const CACHE = "compuesto-v10";
const SHELL = [
  "./", "index.html", "css/app.css", "manifest.webmanifest", "icons/icon-192.png",
  "vendor/chart.umd.min.js", "js/sim.js", "js/app.js",
  "js/core/model.js", "js/core/journey.js", "js/core/ledger.js", "js/lib/finance.js", "js/lib/format.js", "js/lib/dom.js", "js/lib/store.js", "js/lib/charts.js",
  "js/views/shared.js", "js/views/mando.js", "js/views/mes.js", "js/views/deudas.js", "js/views/bolsas.js", "js/views/operar.js", "js/views/portafolio.js", "js/views/plan.js",
  "js/views/estres.js", "js/views/berkshire.js", "js/views/bitacora.js", "js/views/aprende.js", "js/views/mas.js",
  "js/views/apto.js", "js/views/universo.js", "js/views/vivienda.js", "js/views/primas.js", "js/views/ley2028.js",
  "data/portfolio.json", "data/plan.json",
];
const DATA = ["data/portfolio.json", "data/quotes.json", "data/plan.json"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting())); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  const key = DATA.find(d => url.pathname.endsWith(d)) || e.request;
  e.respondWith(fetch(e.request).then(r => {
    if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
    return r;
  }).catch(() => caches.match(key, { ignoreSearch: true })));
});
