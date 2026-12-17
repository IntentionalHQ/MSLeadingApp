// MS Leading service worker.
// Strategy:
//  - App shell (HTML/JS/CSS/icons/manifest) → cache-first, background revalidate.
//  - Supabase REST (writes and reads) → network-first with cache fallback for reads.
//  - We NEVER cache POST/PATCH/DELETE responses.
//
// Version bump forces cache clear.
const CACHE = "msleading-v5";
const APP_SHELL = ["/", "/manifest.webmanifest", "/icon.svg", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(APP_SHELL).catch(() => {}))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  const url = new URL(req.url);

  // Only handle same-origin GETs and Supabase REST reads
  const isSameOrigin = url.origin === self.location.origin;
  const isSupabase = url.hostname.endsWith(".supabase.co");

  if (req.method !== "GET") return; // pass through — writes go through app queue

  if (isSameOrigin) {
    // network-first for HTML, cache-first for assets
    if (req.destination === "document") {
      event.respondWith(
        fetch(req).then((r) => { caches.open(CACHE).then((c) => c.put(req, r.clone())); return r; })
          .catch(() => caches.match(req).then((m) => m || caches.match("/")))
      );
      return;
    }
    event.respondWith(
      caches.match(req).then((cached) =>
        cached || fetch(req).then((r) => { caches.open(CACHE).then((c) => c.put(req, r.clone())); return r; })
      )
    );
    return;
  }

  if (isSupabase) {
    // Network-first, fall back to cached GET on offline
    event.respondWith(
      fetch(req).then((r) => {
        if (r.ok) caches.open(CACHE).then((c) => c.put(req, r.clone()));
        return r;
      }).catch(() => caches.match(req).then((m) => m || new Response(JSON.stringify([]), { headers: { "content-type": "application/json" } })))
    );
  }
});

// ---------------------------------------------------------------- push
// A new chat message (see app/api/push/chat). Always show something: phones
// switch push off for apps that receive one without showing a notification.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(
    self.registration.showNotification(data.title || "MS School Leading", {
      body: data.body || "New message",
      icon: "/icon-192.png",
      badge: "/favicon-32.png",
      tag: "chat",        // one notification for the chat, updated with the newest message
      renotify: true,     // ...but still buzz for each new one
      data: { url: data.url || "/chat" },
    })
  );
});

// Tapping the notification opens the chat (reusing an open app window if there is one).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/chat", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((wins) => {
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (win) return win.focus().then((w) => (w && "navigate" in w ? w.navigate(url) : null));
      return self.clients.openWindow(url);
    })
  );
});
