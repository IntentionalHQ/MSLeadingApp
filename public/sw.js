// MS Leading service worker.
// Strategy:
//  - Built JS/CSS/fonts (/_next/static, file names change every build) → cache-first.
//  - Pages and Next's page data for tab switches (RSC requests) → network-first,
//    falling back to the saved copy when offline or after 4 s of a stuck network.
//    (v5 served page data cache-first forever: after a deploy that old data
//    no longer matched the new build, and Next answered every tab tap with a
//    full page reload.)
//  - Icons, manifest and other public files → saved copy at once, refreshed behind.
//  - Supabase reads → network-first; the saved copy when offline or after 4 s of
//    a stuck network (not just after a save, when it would show the old data).
//  - /api routes → never cached.
//  - We NEVER cache POST/PATCH/DELETE responses.
//
// Version bump forces cache clear (v6 drops the stale page data v5 kept).
const CACHE = "msleading-v6";
const SLOW_NETWORK_MS = 4000;

const save = (req, res) => {
  if (res && res.ok && res.type !== "opaque") {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
  }
  return res;
};

// Saved Supabase answers are only for offline, and every distinct query is a
// new entry, so keep the newest MAX_SUPABASE_ENTRIES and drop older ones
// (the cache used to grow until the next version bump).
const MAX_SUPABASE_ENTRIES = 300;
let trimTimer = null;
function trimSoon() {
  if (trimTimer) return;
  trimTimer = setTimeout(() => {
    trimTimer = null;
    caches.open(CACHE).then(async (c) => {
      const keys = (await c.keys()).filter((r) => new URL(r.url).hostname.endsWith(".supabase.co"));
      const extra = keys.length - MAX_SUPABASE_ENTRIES;
      // keys() lists the longest-ago saved first (saving again moves an answer
      // to the end), so the answers not seen for longest go first.
      for (let i = 0; i < extra; i++) await c.delete(keys[i]);
    }).catch(() => {});
  }, 10000);
}

// Network first. If the network fails, or hangs past SLOW_NETWORK_MS while we
// have a saved copy, use the saved copy (the network answer still refreshes it).
function networkFirst(req, fallback, slowOk = () => true) {
  const network = fetch(req).then((r) => save(req, r));
  const saved = () => caches.match(req).then((m) => m || (fallback ? fallback() : undefined));
  return new Promise((resolve, reject) => {
    let settled = false;
    const done = (r) => { if (!settled && r) { settled = true; resolve(r); } };
    const timer = setTimeout(() => { if (slowOk()) caches.match(req).then(done); }, SLOW_NETWORK_MS);
    network.then((r) => { clearTimeout(timer); done(r); }).catch(() => {
      clearTimeout(timer);
      saved().then((m) => { if (m) done(m); else if (!settled) reject(new TypeError("offline")); });
    });
  });
}
// When this phone last saved something. Marking a chat read doesn't count.
const AFTER_SAVE_MS = 30000;
let lastSave = 0;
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

  if (req.method !== "GET") { // pass through — writes go through app queue
    if (isSupabase && req.method !== "HEAD" && url.pathname.startsWith("/rest/v1/") && !/\/rpc\/(chat_unread|mark_chat_read)$/.test(url.pathname)) lastSave = Date.now();
    return;
  }

  if (isSameOrigin) {
    if (url.pathname.startsWith("/api/")) return; // always live
    // Built files: their names change every build, so a saved copy is always right.
    if (url.pathname.startsWith("/_next/static/")) {
      event.respondWith(caches.match(req).then((cached) => cached || fetch(req).then((r) => save(req, r))));
      return;
    }
    // Pages, and Next's page data for in-app navigation (RSC). Must be fresh
    // enough to match the running build; the saved copy is for offline.
    const isRsc = req.headers.get("RSC") === "1" || url.searchParams.has("_rsc");
    if (req.destination === "document" || isRsc) {
      if (isRsc && req.headers.get("Next-Router-Prefetch")) return; // prefetches: let the browser handle them
      // Offline, a page opened with different ?options than the saved copy
      // (Lead opens a deck as /cards/x/present?back=…) still gets that page;
      // only a page never opened falls back to the home screen.
      event.respondWith(networkFirst(req, req.destination === "document"
        ? () => caches.match(req, { ignoreSearch: true }).then((m) => m || caches.match("/"))
        : undefined));
      return;
    }
    // Icons, manifest, other public files: saved copy now, refresh behind.
    event.respondWith(
      caches.match(req).then((cached) => {
        const fresh = fetch(req).then((r) => save(req, r));
        if (cached) { fresh.catch(() => {}); return cached; }
        return fresh;
      })
    );
    return;
  }

  if (isSupabase) {
    // Network-first, fall back to cached GET on offline. Offline with nothing
    // saved: answer with an error, not an empty list. (v5 answered `[]`, which
    // looked like "no Sundays / no teams" and made screens wipe what they had
    // saved on the phone.)
    trimSoon();
    event.respondWith(
      networkFirst(req, undefined, () => Date.now() - lastSave > AFTER_SAVE_MS).catch(() => new Response(
        JSON.stringify({ message: "Offline and not saved on this device", code: "offline" }),
        { status: 504, headers: { "content-type": "application/json" } }, // 504, not 503: supabase-js retries 503s
      ))
    );
  }
});

// ---------------------------------------------------------------- push
// A new chat message (see app/api/push/chat). Always show something: phones
// switch push off for apps that receive one without showing a notification.
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  event.waitUntil(Promise.all([
    self.registration.showNotification(data.title || "MS School Leading", {
      body: data.body || "New message",
      icon: "/icon-192.png",
      badge: "/favicon-32.png",
      tag: "chat",        // one notification for the chat, updated with the newest message
      renotify: true,     // ...but still buzz for each new one
      data: { url: data.url || "/chat" },
    }),
    // The unread count on the Home Screen icon. The server works it out
    // for this person (v29); older servers send none, so leave it alone.
    setBadge(data.badge),
    // An open app refreshes its Chat tab badge straight away.
    self.clients.matchAll({ type: "window" })
      .then((wins) => wins.forEach((w) => w.postMessage({ type: "chat-push" })))
      .catch(() => {}),
  ]));
});

// Badging API, from the worker: iPhone (iOS 16.4+, installed to the Home
// Screen, notifications allowed) and installed Chrome/Edge apps.
function setBadge(n) {
  const nav = self.navigator;
  if (typeof n !== "number" || !nav) return Promise.resolve();
  const p = n > 0 ? nav.setAppBadge && nav.setAppBadge(n) : nav.clearAppBadge && nav.clearAppBadge();
  return Promise.resolve(p).catch(() => {});
}

// Tapping the notification opens the chat (reusing an open app window if there is one).
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/chat", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(async (wins) => {
      const win = wins.find((w) => new URL(w.url).origin === self.location.origin);
      if (!win) return self.clients.openWindow(url);
      const focused = await win.focus().catch(() => win);
      if (new URL(focused.url).href === url) return focused;
      // navigate() only works for pages this worker controls; otherwise open it fresh.
      try { return await focused.navigate(url); } catch { return self.clients.openWindow(url); }
    })
  );
});
