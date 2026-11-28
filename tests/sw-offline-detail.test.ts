import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const ORIGIN = "https://toolbox.test";

function loadServiceWorker() {
  const source = fs.readFileSync(path.resolve(process.cwd(), "public/sw.js"), "utf8");
  const caches = new Map<string, Map<string, Response>>();
  const keyOf = (req: Request | string, ignoreSearch = false) => {
    const url = new URL(typeof req === "string" ? req : req.url, ORIGIN);
    return ignoreSearch ? url.origin + url.pathname : url.href;
  };
  const cacheStorage = {
    async open(name: string) {
      const store = caches.get(name) ?? new Map<string, Response>();
      caches.set(name, store);
      return {
        async match(req: Request | string, opts?: { ignoreSearch?: boolean }) {
          if (opts?.ignoreSearch) {
            const wanted = keyOf(req, true);
            for (const [k, v] of store) if (keyOf(k, true) === wanted) return v.clone();
            return undefined;
          }
          return store.get(keyOf(req))?.clone();
        },
        async put(req: Request | string, res: Response) {
          store.set(keyOf(req), res.clone());
        },
        async delete(req: Request | string, opts?: { ignoreSearch?: boolean }) {
          let removed = false;
          for (const k of [...store.keys()]) {
            if (keyOf(k, opts?.ignoreSearch) === keyOf(req, opts?.ignoreSearch)) removed = store.delete(k) || removed;
          }
          return removed;
        },
        async keys() {
          return [...store.keys()].map((url) => ({ url }));
        },
        async addAll(urls: string[]) {
          for (const u of urls) store.set(keyOf(u), new Response(`shell:${u}`, { status: 200 }));
        },
      };
    },
    async delete(name: string) {
      return caches.delete(name);
    },
    async keys() {
      return [...caches.keys()];
    },
  };

  const network = { online: true, document: "" };
  const fetchMock = async (req: Request | string) => {
    if (!network.online) throw new TypeError("Failed to fetch");
    const url = typeof req === "string" ? req : req.url;
    return new Response(network.document || `page:${new URL(url, ORIGIN).pathname}`, { status: 200 });
  };

  const listeners = new Map<string, Array<(e: unknown) => void>>();
  vm.runInNewContext(source, {
    self: {
      location: { origin: ORIGIN },
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      addEventListener(type: string, fn: (e: unknown) => void) {
        listeners.set(type, [...(listeners.get(type) ?? []), fn]);
      },
    },
    caches: cacheStorage,
    fetch: fetchMock,
    URL,
    Response,
    Promise,
    Set,
  });

  async function message(data: Record<string, unknown>) {
    let reply: unknown;
    const pending: Promise<unknown>[] = [];
    for (const fn of listeners.get("message") ?? []) {
      fn({
        data,
        ports: [{ postMessage: (p: unknown) => (reply = p) }],
        waitUntil: (p: Promise<unknown>) => pending.push(p),
      });
    }
    await Promise.all(pending);
    return reply as { ok: boolean };
  }

  async function navigate(pathname: string) {
    let responded: Promise<Response> | undefined;
    for (const fn of listeners.get("fetch") ?? []) {
      fn({
        request: { method: "GET", url: ORIGIN + pathname, mode: "navigate", destination: "document" },
        respondWith: (p: Promise<Response>) => (responded = p),
      });
    }
    assert.ok(responded, "navigation handled by the service worker");
    const res = await responded!;
    return { status: res.status, body: await res.text() };
  }

  return { network, message, navigate, cacheStorage };
}

test("an already-read tool detail opened by client navigation reopens offline", async () => {
  const sw = loadServiceWorker();
  // Installed shell: "/" is cached, no /tools/* document yet.
  await (await sw.cacheStorage.open("toolbox-shell-v1")).put(`${ORIGIN}/`, new Response("shell:/"));
  await sw.message({ type: "ACCOUNT_ACTIVE", accountId: "user-A" });

  assert.equal((await sw.message({ type: "TOOL_SHELL", action: "cache", path: "/tools/tool-1" })).ok, true);

  sw.network.online = false;
  assert.deepEqual(await sw.navigate("/tools/tool-1"), { status: 200, body: "page:/tools/tool-1" });
  // Event deep links share the same document.
  assert.deepEqual(await sw.navigate("/tools/tool-1?event=e1"), { status: 200, body: "page:/tools/tool-1" });
});

test("an unread tool detail offline gets an explicit offline page, never the library shell or another tool", async () => {
  const sw = loadServiceWorker();
  await (await sw.cacheStorage.open("toolbox-shell-v1")).put(`${ORIGIN}/`, new Response("shell:/"));
  await sw.message({ type: "ACCOUNT_ACTIVE", accountId: "user-A" });
  await sw.message({ type: "TOOL_SHELL", action: "cache", path: "/tools/tool-1" });

  sw.network.online = false;
  const res = await sw.navigate("/tools/tool-2");
  assert.equal(res.status, 503);
  assert.match(res.body, /离线模式/);
  assert.doesNotMatch(res.body, /shell:\/|tool-1/);
  // Other routes keep the app shell fallback.
  assert.equal((await sw.navigate("/")).body, "shell:/");
});

test("tool shells are not cached after sign-out, are dropped on forget, and reject non-tool paths", async () => {
  const sw = loadServiceWorker();
  await sw.message({ type: "ACCOUNT_ACTIVE", accountId: "user-A" });
  await sw.message({ type: "TOOL_SHELL", action: "cache", path: "/tools/tool-1" });
  await sw.message({ type: "TOOL_SHELL", action: "forget", path: "/tools/tool-1" });
  assert.equal((await sw.message({ type: "TOOL_SHELL", action: "cache", path: "/api/tools" })).ok, false);
  assert.equal((await sw.message({ type: "TOOL_SHELL", action: "cache", path: "//evil.test/tools/x" })).ok, false);

  sw.network.online = false;
  assert.equal((await sw.navigate("/tools/tool-1")).status, 503, "forgotten tool is no longer served");

  sw.network.online = true;
  await sw.message({ type: "CLEAR_PRIVATE_CACHES", reason: "signout", suspend: true });
  assert.equal((await sw.message({ type: "TOOL_SHELL", action: "cache", path: "/tools/tool-3" })).ok, false);
  sw.network.online = false;
  assert.equal((await sw.navigate("/tools/tool-3")).status, 503);
});

test("first-visit detail caches its shared scripts and styles before completing", async () => {
  const sw = loadServiceWorker();
  sw.network.document = '<script src="/_next/static/chunks/runtime.js"></script><link href="/_next/static/css/app.css"><img src="/private.jpg">';
  assert.equal((await sw.message({type: "TOOL_SHELL", action: "cache", path: "/tools/example"})).ok, true);
  const assets = await sw.cacheStorage.open("toolbox-static-v1");
  assert.ok(await assets.match("/_next/static/chunks/runtime.js"));
  assert.ok(await assets.match("/_next/static/css/app.css"));
  assert.equal(await assets.match("/private.jpg"), undefined);
});

test("shared dossiers are checked on the network and never served from an old shell", async () => {
  const sw = loadServiceWorker();
  const shell = await sw.cacheStorage.open("toolbox-shell-v1");
  await shell.put(ORIGIN + "/share/revoked", new Response("stale dossier"));

  sw.network.online = false;
  const offline = await sw.navigate("/share/revoked");
  assert.equal(offline.status, 503);
  assert.doesNotMatch(offline.body, /stale dossier/);

  sw.network.online = true;
  assert.equal((await sw.navigate("/share/active")).status, 200);
  assert.equal(await shell.match(ORIGIN + "/share/active"), undefined);
});
