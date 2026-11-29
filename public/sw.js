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
const TOOL_SHELL_PATH = /^\/tools\/[^/?#]+$/;

function offlineToolPage() {
  return new Response(
    '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>离线 · 工具库</title></head>' +
      '<body style="font-family:system-ui,sans-serif;max-width:480px;margin:15vh auto;padding:0 16px;text-align:center;color:#1f2937">' +
      '<h1 style="font-size:16px">离线模式：这个工具详情还没有保存在本机</h1>' +
      '<p style="font-size:14px;color:#6b7280">联网后打开一次详情，之后离线也能查看。</p>' +
      '<p><a href="/" style="color:#2563eb">返回工具库</a></p></body></html>',
    { status: 503, headers: { "Content-Type": "text/html; charset=utf-8" } }
  );
}

const SHELL_URLS = [
  "/",
  "/feed",
  "/icons/toolbox-v2.svg",
  "/icons/toolbox-favicon-v2.svg",
  "/icons/toolbox-32-v2.png",
  "/icons/toolbox-192-v2.png",
  "/icons/toolbox-512-v2.png",
  "/icons/toolbox-maskable-v2.png",
  "/icons/toolbox-apple-v2.png",
];

function isShareDossier(url) {
  return url.origin === self.location.origin && url.pathname.startsWith("/share/");
}

let privateCacheEpoch = 0;
let cachingSuspended = false;
let activeAccountId = null;

// On the first visit shared chunks may load before the worker controls the page.
async function cacheDocumentAssets(response) {
  const html = await response.clone().text();
  const paths = new Set(Array.from(
    html.matchAll(/(?:src|href)="(\/_next\/static\/[^"?#]+\.(?:js|css)(?:\?[^"#]*)?)"/g),
    match => match[1].replaceAll("&amp;", "&")
  ));
  const cache = await caches.open(STATIC_CACHE);
  await Promise.all(Array.from(paths, async path => {
    if (await cache.match(path)) return;
    const asset = await fetch(path);
    if (!asset.ok) throw new Error("Offline asset unavailable");
    await cache.put(path, asset);
  }));
}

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
      .then(async () => {
        const shell = await caches.open(SHELL_CACHE);
        const keys = await shell.keys();
        await Promise.all(keys.filter(key => isShareDossier(new URL(key.url))).map(key => shell.delete(key)));
      })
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

  if (data.type === "TOOL_SHELL") {
    // Detail pages are normally opened by client-side navigation, which never
    // produces a navigation request. The page asks for its own document to be
    // cached once its detail has loaded so a later offline visit can open it.
    const path = typeof data.path === "string" ? data.path : "";
    if (!TOOL_SHELL_PATH.test(path)) {
      reply({ ok: false });
      return;
    }
    const target = new URL(path, self.location.origin).href;
    const requestEpoch = privateCacheEpoch;
    if (data.action === "forget") {
      event.waitUntil(
        caches
          .open(SHELL_CACHE)
          .then((cache) => cache.delete(target, { ignoreSearch: true }))
          .catch(() => undefined)
          .then(() => reply({ ok: true }))
      );
      return;
    }
    if (cachingSuspended) {
      reply({ ok: false });
      return;
    }
    event.waitUntil(
      fetch(target, { credentials: "same-origin" })
        .then(async (response) => {
          if (!response.ok || requestEpoch !== privateCacheEpoch || cachingSuspended) return false;
          await cacheDocumentAssets(response);
          const cache = await caches.open(SHELL_CACHE);
          if (requestEpoch !== privateCacheEpoch || cachingSuspended) return false;
          await cache.put(target, response);
          return true;
        })
        .catch(() => false)
        .then((ok) => reply({ ok }))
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
  if (cached && !(request.mode === "cors" && cached.type === "opaque")) {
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
  const url = new URL(request.url);
  const sameOrigin = url.origin === self.location.origin;
  if (request.method === "POST" && request.mode === "navigate" && request.destination === "document" &&
      sameOrigin && url.pathname === "/receive") {
    // The server can validate Fetch Metadata before authorizing automatic import.
    event.respondWith(fetch(request.clone()).catch(async () => {
      const form = await request.formData();
      const fragment = new URLSearchParams();
      for (const key of ["url", "text", "title"]) {
        const value = form.get(key);
        if (typeof value === "string") fragment.set(key, value.slice(0, 8192));
      }
      return Response.redirect(self.location.origin + "/#receive=" + fragment.toString(), 303);
    }));
    return;
  }
  if (request.method !== "GET") return;

  if (request.mode === "navigate" && isShareDossier(url)) {
    // A cached document would outlive its share grant.
    event.respondWith(fetch(request, { cache: "no-store" }).catch(() => new Response("请联网后打开分享链接。", {
      status: 503,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    })));
    return;
  }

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
          if (isPrivateToolRoute) {
            // The detail shell reads its id from the URL it was rendered for,
            // so another page's document cannot stand in for this one.
            if (!cachingSuspended) {
              const shell = await cache.match(url.origin + url.pathname, { ignoreSearch: true });
              if (shell) return shell;
            }
            return offlineToolPage();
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
