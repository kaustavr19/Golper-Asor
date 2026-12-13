// গল্পের আসর service worker: makes the app installable and quick to reopen.
// Only this site's own files are cached. Stories still stream from YouTube,
// so listening needs a connection; the shell and catalogue open offline.
const VERSION = "golper-asor-v2";
const SHELL = ["/", "/catalogue.json", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/favicon-32.png", "/brand/wordmark.png"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== VERSION).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const put = (request, response) => {
  if (response.ok && response.type === "basic") {
    const copy = response.clone();
    caches.open(VERSION).then((cache) => cache.put(request, copy));
  }
  return response;
};

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // YouTube, fonts, presence: straight to the network

  // Pages: always try for the latest build, fall back to the cached shell offline.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request).then((response) => put("/", response)).catch(() => caches.match("/")));
    return;
  }

  // Catalogue: answer from cache at once, refresh it in the background.
  if (url.pathname === "/catalogue.json") {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fresh = fetch(request).then((response) => put(request, response));
        return cached || fresh;
      }),
    );
    return;
  }

  // Hashed build assets, icons and artwork never change at the same URL.
  if (url.pathname.startsWith("/assets/") || /\.(png|jpe?g|webp|svg|woff2?)$/.test(url.pathname)) {
    event.respondWith(caches.match(request).then((cached) => cached || fetch(request).then((response) => put(request, response))));
  }
});
