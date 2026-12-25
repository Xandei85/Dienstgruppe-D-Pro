// Offline-Unterstützung: App-Dateien zwischenspeichern, Daten immer frisch laden.
const CACHE = "dgdpro-v4";
const FILES = ["./", "index.html", "css/app.css", "js/calc.js", "js/store.js", "js/app.js", "js/config.js", "manifest.json", "icons/icon.svg", "icons/icon-192.png", "icons/icon-180.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return; // Datenbank-Anfragen nie cachen
  e.respondWith(fetch(e.request).then((r) => { const copy = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); return r; }).catch(() => caches.match(e.request)));
});
