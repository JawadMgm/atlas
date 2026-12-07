/* Caches the app shell so Atlas opens instantly and offline. Sheet data is never cached here. */
const CACHE = "atlas-v13";
const SHELL = ["./", "index.html", "app.css", "demo.js", "app.js", "chat.js", "globe.js", "reminders.js", "manifest.webmanifest",
  "icons/icon-192.png", "icons/icon-512.png", "icons/maskable-512.png", "icons/apple-touch-icon.png"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: "reload" }))))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE && k !== "atlas-reminder").map(k => caches.delete(k)))).then(() => self.clients.claim()));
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

/* Evening reminder with the app closed (installed Atlas on Android, roughly hourly). */
self.addEventListener("periodicsync", e => {
  if(e.tag !== "atlas-reminder") return;
  e.waitUntil((async () => {
    const c = await caches.open("atlas-reminder"), r = await c.match("./__reminder");
    if(!r) return;
    const s = await r.json(), now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    if(!s.on || !s.text || s.date !== today || s.shown === today || now.getHours() !== 19) return;
    await self.registration.showNotification("Post tonight, 8–9 PM", { body: s.text, icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "atlas-evening", data: { url: "./" } });
    s.shown = today; await c.put("./__reminder", new Response(JSON.stringify(s)));
  })());
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(ws => {
    const w = ws.find(x => x.url.startsWith(self.registration.scope));
    return w ? w.focus() : self.clients.openWindow((e.notification.data && e.notification.data.url) || "./");
  }));
});
