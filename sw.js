/**
 * DecideForMe — Offline-First Service Worker
 */

const CACHE_NAME = "decide-for-me-pwa-v106";
const FIREBASE_SDK_CACHE = "decide-for-me-firebase-sdk-v2";
const PRECACHE_ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./defaults.js",
  "./logic.js",
  "./themes.js",
  "./effects.js",
  "./calendar.js",
  "./app.js",
  "./firebase-sync.js",
  "./firebase-social.js",
  "./manifest.json",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/apple-touch-icon.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) =>
        cache.addAll(
          PRECACHE_ASSETS.map((url) => new Request(url, { cache: "no-cache" }))
        )
      )
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME && key !== FIREBASE_SDK_CACHE)
            .map((staleKey) => caches.delete(staleKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Cache-first for immutable versioned Firebase SDK ESM modules on gstatic
  if (
    url.origin === "https://www.gstatic.com" &&
    url.pathname.startsWith("/firebasejs/")
  ) {
    event.respondWith(
      caches.open(FIREBASE_SDK_CACHE).then((cache) =>
        cache.match(request).then((cached) => {
          if (cached) return cached;
          return fetch(request).then((networkResponse) => {
            if (networkResponse && networkResponse.ok) {
              cache.put(request, networkResponse.clone());
            }
            return networkResponse;
          });
        })
      )
    );
    return;
  }

  if (url.origin !== self.location.origin) return;
  if (request.cache === "no-store" || url.searchParams.has("_ts")) return;

  const matchOptions = request.mode === "navigate" ? { ignoreSearch: true } : undefined;

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(request, matchOptions).then((cachedResponse) => {
        const networkFetch = fetch(request)
          .then((networkResponse) => {
            if (
              networkResponse &&
              networkResponse.status === 200 &&
              networkResponse.type === "basic"
            ) {
              if (request.mode === "navigate") {
                cache.put("./index.html", networkResponse.clone());
                cache.put("./", networkResponse.clone());
              } else {
                cache.put(request, networkResponse.clone());
              }
            }
            return networkResponse;
          })
          .catch(() => {
            if (request.mode === "navigate") {
              return cache.match("./index.html").then(
                (fallback) => fallback || new Response("Offline", { status: 503, statusText: "Offline" })
              );
            }
            return cachedResponse || new Response("", { status: 503, statusText: "Offline" });
          });

        if (cachedResponse) {
          event.waitUntil(networkFetch.catch(() => {}));
          return cachedResponse;
        }

        return networkFetch;
      })
    )
  );
});
