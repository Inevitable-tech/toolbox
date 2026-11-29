/* Toolbox PWA Service Worker
 * - Versioned app shell caching (HTML navigation + Next.js static assets)
 * - On-demand tool thumbnail caching with bounded LRU eviction
 * - Epoch-gated private cache clearing on sign-out and account switch so
 *   in-flight image or detail-shell fetches cannot repopulate after logout
 * - Never intercepts /api/* mutation/auth responses (offline data lives in IndexedDB)
 */

const SHELL_CACHE = "toolbox-shell-v1";
const STATIC_CACHE = "toolbox-static-v1";
const THUMB_CACHE = "toolbox-thumbs-v1";
const MAX_THUMBS = 120;

const SHELL_URLS = ["/", "/feed", "/manifest.webmanifest", "/icons/icon-192.svg"];

let privateCacheEpoch = 0;
let cachingSuspended = false;
let activeAccountId = null;

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS).catch(() => undefined))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  const validCaches = new Set([SHELL_CACHE, STATIC_CACHE, THUMB_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys.map((key) => {
            if (!validCaches.has(key)) {
              return caches.delete(key);
            }
            return undefined;
          })
        )
      )
      .then(() => self.clients.claim())
  );
});

async function clearPrivateCachesInternal() {
  await caches.delete(THUMB_CACHE).catch(() => undefined);
  try {
    const shell = await caches.open(SHELL_CACHE);
    const keys = await shell.keys();
    await Promise.all(
      keys.map((req) => {
        try {
          const u = new URL(req.url);
          if (u.pathname.startsWith("/tools/")) {
            return shell.delete(req);
          }
        } catch {
          // ignore invalid URLs
        }
        return undefined;
      })
    );
  } catch {
    // Non-fatal
  }
}

self.addEventListener("message", (event) => {
  const data = event.data && typeof event.data === "object" ? event.data : null;
  if (!data || typeof data.type !== "string") return;

  const reply = (payload) => {
    if (event.ports && event.ports[0]) {
      try {
        event.ports[0].postMessage(payload);
      } catch {
        // ignore closed port
      }
    }
  };

  if (data.type === "CLEAR_PRIVATE_CACHES") {
    // Bump epoch synchronously BEFORE deleting caches so any in-flight fetch
    // from an earlier epoch cannot repopulate THUMB_CACHE or /tools/* shell.
    privateCacheEpoch += 1;
    if (data.suspend === true || data.reason === "signout") {
      cachingSuspended = true;
      activeAccountId = null;
    }
    const epoch = privateCacheEpoch;
    event.waitUntil(
      clearPrivateCachesInternal().then(() => reply({ ok: true, epoch }))
    );
    return;
  }

  if (data.type === "ACCOUNT_ACTIVE") {
    const nextAccountId =
      typeof data.accountId === "string" && data.accountId.length > 0
        ? data.accountId
        : null;

    if (!nextAccountId) {
      privateCacheEpoch += 1;
      cachingSuspended = true;
      activeAccountId = null;
      const epoch = privateCacheEpoch;
      event.waitUntil(
        clearPrivateCachesInternal().then(() => reply({ ok: true, epoch }))
      );
      return;
    }

    if (activeAccountId && activeAccountId !== nextAccountId) {
      privateCacheEpoch += 1;
      activeAccountId = nextAccountId;
      cachingSuspended = false;
      const epoch = privateCacheEpoch;
      event.waitUntil(
        clearPrivateCachesInternal().then(() => reply({ ok: true, epoch }))
      );
      return;
    }

    activeAccountId = nextAccountId;
    cachingSuspended = false;
    reply({ ok: true, epoch: privateCacheEpoch });
  }
});

async function trimThumbnailCache(expectedEpoch) {
  if (expectedEpoch !== privateCacheEpoch || cachingSuspended) return;
  const cache = await caches.open(THUMB_CACHE);
  const keys = await cache.keys();
  if (keys.length <= MAX_THUMBS) return;
  if (expectedEpoch !== privateCacheEpoch || cachingSuspended) return;
  const excess = keys.length - MAX_THUMBS;
  for (let i = 0; i < excess; i++) {
    if (expectedEpoch !== privateCacheEpoch || cachingSuspended) return;
    await cache.delete(keys[i]);
  }
}

async function handleThumbnailRequest(request) {
  const requestEpoch = privateCacheEpoch;

  // When signed out (caching suspended), never read or write private thumbnails
  if (cachingSuspended) {
    try {
      return await fetch(request);
    } catch {
      return new Response("", { status: 404 });
    }
  }

  const cache = await caches.open(THUMB_CACHE);
  const cached = await cache.match(request);
  if (cached) {
    if (requestEpoch === privateCacheEpoch && !cachingSuspended) {
      // Re-insert to approximate LRU ordering, guarded against epoch changes
      const copy = cached.clone();
      cache
        .delete(request)
        .then(() => {
          if (requestEpoch !== privateCacheEpoch || cachingSuspended) return undefined;
          return cache.put(request, copy);
        })
        .catch(() => undefined);
    }
    return cached;
  }

  try {
    const response = await fetch(request);
    if (
      requestEpoch === privateCacheEpoch &&
      !cachingSuspended &&
      response &&
      (response.ok || response.type === "opaque")
    ) {
      const copy = response.clone();
      caches
        .open(THUMB_CACHE)
        .then((freshCache) => {
          if (requestEpoch !== privateCacheEpoch || cachingSuspended) return undefined;
          return freshCache.put(request, copy).then(() => trimThumbnailCache(requestEpoch));
        })
        .catch(() => undefined);
    }
    return response;
  } catch {
    return new Response("", { status: 404 });
  }
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Never cache API or auth endpoints in SW — IndexedDB manages account-scoped offline data
  if (url.origin === self.location.origin && url.pathname.startsWith("/api/")) {
    return;
  }

  // Immutable Next.js build assets: cache-first
  if (url.origin === self.location.origin && url.pathname.startsWith("/_next/static/")) {
    event.respondWith(
      caches.open(STATIC_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      })
    );
    return;
  }

  // Static app icons live in SHELL_CACHE, not private THUMB_CACHE
  if (url.origin === self.location.origin && url.pathname.startsWith("/icons/")) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const response = await fetch(request);
        if (response.ok) {
          cache.put(request, response.clone()).catch(() => undefined);
        }
        return response;
      })
    );
    return;
  }

  // On-demand website thumbnails / images: epoch-guarded LRU cache
  if (request.destination === "image") {
    event.respondWith(handleThumbnailRequest(request));
    return;
  }

  // App navigation: network-first with cached app shell fallback
  if (request.mode === "navigate" && url.origin === self.location.origin) {
    const requestEpoch = privateCacheEpoch;
    const isPrivateToolRoute = url.pathname.startsWith("/tools/");

    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response.ok) {
            const canCacheThisRoute =
              !isPrivateToolRoute ||
              (requestEpoch === privateCacheEpoch && !cachingSuspended);
            if (canCacheThisRoute) {
              const copy = response.clone();
              caches
                .open(SHELL_CACHE)
                .then((cache) => {
                  if (
                    isPrivateToolRoute &&
                    (requestEpoch !== privateCacheEpoch || cachingSuspended)
                  ) {
                    return undefined;
                  }
                  return cache.put(request, copy);
                })
                .catch(() => undefined);
            }
          }
          return response;
        })
        .catch(async () => {
          const cache = await caches.open(SHELL_CACHE);
          if (!isPrivateToolRoute || !cachingSuspended) {
            const direct = await cache.match(request);
            if (direct) return direct;
          }
          if (url.pathname.startsWith("/feed")) {
            const feedShell = await cache.match("/feed");
            if (feedShell) return feedShell;
          }
          const rootShell = await cache.match("/");
          if (rootShell) return rootShell;
          return new Response("离线模式：请恢复网络连接后重试。", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" },
          });
        })
    );
  }
});
