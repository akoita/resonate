/*
 * Resonate service worker: app shell and offline page.
 *
 * Scope on purpose:
 * - Page loads go to the network first. Only when the network fails does the
 *   worker answer, with the offline page, instead of a browser error.
 * - Hashed build assets under /_next/static/ never change, so they are kept
 *   (cache first, capped) to open the app shell faster.
 * - API answers, audio, images from other origins and anything that is not a
 *   GET are never touched: they go straight to the network as before.
 *
 * Bump CACHE_VERSION to drop every cache this worker made.
 */
const CACHE_VERSION = "v1";
const SHELL_CACHE = `resonate-shell-${CACHE_VERSION}`;
const STATIC_CACHE = `resonate-static-${CACHE_VERSION}`;
const OFFLINE_URL = "/offline.html";
// The offline page is self-contained (inline styles and logo), so it is the whole shell.
const SHELL_ASSETS = [OFFLINE_URL];
const STATIC_CACHE_MAX_ENTRIES = 150;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_ASSETS.map((url) => new Request(url, { cache: "reload" }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([SHELL_CACHE, STATIC_CACHE]);
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => name.startsWith("resonate-") && !keep.has(name)).map((name) => caches.delete(name)),
      );
      // Start page requests while the worker boots, so network-first costs nothing.
      if (self.registration.navigationPreload) {
        await self.registration.navigationPreload.enable();
      }
      await self.clients.claim();
    })(),
  );
});

async function trimCache(cacheName, maxEntries) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  if (keys.length <= maxEntries) return;
  await Promise.all(keys.slice(0, keys.length - maxEntries).map((key) => cache.delete(key)));
}

async function handleNavigation(event) {
  try {
    const preloaded = await event.preloadResponse;
    if (preloaded) return preloaded;
    return await fetch(event.request);
  } catch {
    const cache = await caches.open(SHELL_CACHE);
    const offline = await cache.match(OFFLINE_URL);
    return offline || Response.error();
  }
}

async function handleStaticAsset(event) {
  const cache = await caches.open(STATIC_CACHE);
  const cached = await cache.match(event.request);
  if (cached) return cached;
  const response = await fetch(event.request);
  if (response.ok && response.type === "basic") {
    const copy = response.clone();
    event.waitUntil(cache.put(event.request, copy).then(() => trimCache(STATIC_CACHE, STATIC_CACHE_MAX_ENTRIES)));
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (request.mode === "navigate") {
    event.respondWith(handleNavigation(event));
    return;
  }
  if (url.pathname.startsWith("/_next/static/")) {
    event.respondWith(handleStaticAsset(event));
  }
});
