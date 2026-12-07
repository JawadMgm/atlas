/* Caches the app shell so Atlas opens instantly and offline. Sheet data is never cached here. */
const CACHE = "atlas-v7";
const SHELL = ["./", "index.html", "app.css", "demo.js", "app.js", "chat.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener("fetch", e => {
  const u = new URL(e.request.url);
  if(e.request.method !== "GET") return;                       // API calls go straight to the network
  if(u.origin === "https://fonts.gstatic.com"){ e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).then(f => { const c = f.clone(); caches.open(CACHE).then(x => x.put(e.request, c)); return f; }))); return; }
  if(u.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request, { cache: "no-cache" }).then(r => { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match("index.html")))
  );
});
