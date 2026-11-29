import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

import {
  ACCOUNT_HEADER,
  ApiError,
  createTool,
  createToolNote,
  deleteToolNote,
  extractConflictNote,
  fetchFeed,
  fetchSession,
  fetchToolDetail,
  fetchToolNotes,
  fetchTools,
  isAccountMismatchError,
  isNoteVersionConflictError,
  isUnauthorizedError,
  mergeFeedEvents,
  setAccountMismatchHandler,
  setUnauthorizedHandler,
  updateTool,
  updateToolNote,
} from "../lib/api/client.ts";
import {
  runBoundedImport,
  syncPendingImportsQueue,
} from "../lib/api/bulk-import.ts";
import {
  ACCOUNT_EVENT_STORAGE_KEY,
  accountGuard,
  createAccountBroadcaster,
  isAccountScopeError,
  type AccountBroadcastEvent,
} from "../lib/offline/account-guard.ts";
import {
  clearUserOfflineData,
  listNoteDrafts,
  listPendingImports,
  putNoteDraft,
  putPendingImport,
  readCachedDetail,
  readCachedFeed,
  readCachedNotes,
  readCatalogTools,
  readSyncMeta,
  replaceCatalogTools,
  resetOfflineDbForTesting,
  upsertCatalogTool,
  writeCachedDetail,
  writeCachedFeed,
  writeCachedNotes,
  writeSyncMeta,
} from "../lib/offline/db.ts";
import type {
  NoteDraft,
  PendingImportItem,
  ProductEvent,
  ToolDetail,
  ToolNote,
  ToolSummary,
} from "../lib/types.ts";

// ---------------------------------------------------------------------------
// Minimal in-memory IndexedDB mock for testing db.ts write gating & isolation
// ---------------------------------------------------------------------------
interface FakeRange {
  kind: "only" | "bound";
  value?: string;
  lower?: string;
  upper?: string;
}

class FakeIDBKeyRange {
  static only(value: string): FakeRange {
    return { kind: "only", value };
  }
  static bound(lower: string, upper: string): FakeRange {
    return { kind: "bound", lower, upper };
  }
}

function makeReq<T>(fn: () => T) {
  const req: {
    result?: T;
    error?: unknown;
    onsuccess: null | (() => void);
    onerror: null | (() => void);
  } = { onsuccess: null, onerror: null };
  queueMicrotask(() => {
    try {
      req.result = fn();
      req.onsuccess?.();
    } catch (e) {
      req.error = e;
      req.onerror?.();
    }
  });
  return req;
}

function createMemoryIndexedDB() {
  const stores = new Map<
    string,
    { keyPath: string; indexes: Map<string, string>; rows: Map<string, Record<string, unknown>> }
  >();

  const db = {
    objectStoreNames: {
      contains(name: string) {
        return stores.has(name);
      },
    },
    createObjectStore(name: string, opts: { keyPath: string }) {
      const entry = {
        keyPath: opts.keyPath,
        indexes: new Map<string, string>(),
        rows: new Map<string, Record<string, unknown>>(),
      };
      stores.set(name, entry);
      return {
        createIndex(indexName: string, keyPath: string) {
          entry.indexes.set(indexName, keyPath);
        },
      };
    },
    transaction(_storeNames: string | string[], _mode: string) {
      let aborted = false;
      const tx: {
        oncomplete: null | (() => void);
        onerror: null | (() => void);
        onabort: null | (() => void);
        error?: unknown;
        abort: () => void;
        objectStore: (name: string) => unknown;
      } = {
        oncomplete: null,
        onerror: null,
        onabort: null,
        abort() {
          aborted = true;
          tx.onabort?.();
        },
        objectStore(name: string) {
          const st = stores.get(name)!;
          return {
            get(key: string) {
              return makeReq(() => st.rows.get(key));
            },
            put(value: Record<string, unknown>) {
              if (!aborted) {
                st.rows.set(String(value[st.keyPath]), structuredClone(value));
              }
            },
            delete(keyOrRange: string | FakeRange) {
              if (aborted) return;
              if (typeof keyOrRange === "string") {
                st.rows.delete(keyOrRange);
              } else if (keyOrRange.kind === "bound") {
                for (const k of Array.from(st.rows.keys())) {
                  if (k >= (keyOrRange.lower ?? "") && k <= (keyOrRange.upper ?? "")) {
                    st.rows.delete(k);
                  }
                }
              }
            },
            index(indexName: string) {
              const field = st.indexes.get(indexName)!;
              return {
                getAll(range: FakeRange) {
                  return makeReq(() => {
                    const out: Record<string, unknown>[] = [];
                    for (const row of st.rows.values()) {
                      if (range.kind === "only" && row[field] === range.value) {
                        out.push(structuredClone(row));
                      }
                    }
                    return out;
                  });
                },
                openCursor(range: FakeRange) {
                  const matchingKeys = Array.from(st.rows.entries())
                    .filter(([, row]) => range.kind === "only" && row[field] === range.value)
                    .map(([k]) => k);
                  let i = 0;
                  const req: {
                    result: unknown;
                    onsuccess: null | (() => void);
                    onerror: null | (() => void);
                  } = { result: null, onsuccess: null, onerror: null };
                  const advance = () => {
                    queueMicrotask(() => {
                      if (i < matchingKeys.length) {
                        const key = matchingKeys[i++];
                        req.result = {
                          delete: () => st.rows.delete(key),
                          continue: advance,
                        };
                      } else {
                        req.result = null;
                      }
                      req.onsuccess?.();
                    });
                  };
                  advance();
                  return req;
                },
              };
            },
          };
        },
      };

      setTimeout(() => {
        if (!aborted) tx.oncomplete?.();
      }, 0);

      return tx;
    },
  };

  const factory = {
    open() {
      const req: {
        result: typeof db;
        onupgradeneeded: null | (() => void);
        onsuccess: null | (() => void);
        onerror: null | (() => void);
      } = { result: db, onupgradeneeded: null, onsuccess: null, onerror: null };
      queueMicrotask(() => {
        if (stores.size === 0) {
          req.onupgradeneeded?.();
        }
        req.onsuccess?.();
      });
      return req;
    },
  };

  return { factory, stores };
}

function makeSampleTool(id: string, name = `Tool ${id}`): ToolSummary {
  return {
    id,
    name,
    domain: `${id}.app`,
    canonicalUrl: `https://${id}.app`,
    aliases: [],
    tagline: null,
    summary: `Summary for ${id}`,
    useCases: [],
    features: [],
    screenshotUrl: null,
    screenshotCapturedAt: null,
    links: { website: `https://${id}.app` },
    community: { status: "ready", sampleCount: 6, positiveRate: 75 },
    enrichmentStatus: "ready",
    collectedAt: "2026-11-26T10:00:00Z",
  };
}

function makeSampleDetail(id: string): ToolDetail {
  return {
    ...makeSampleTool(id),
    description: `Detail for ${id}`,
    communityDetail: {
      status: "ready",
      windowDays: 90,
      sampleCount: 6,
      positiveCount: 4,
      negativeCount: 1,
      mixedCount: 1,
      neutralCount: 0,
      positiveRate: 66.7,
      negativeRate: 16.7,
      mixedRate: 16.7,
      neutralRate: 0,
      platforms: ["Hacker News"],
      positives: [],
      negatives: [],
      mixed: [],
    },
  };
}

function makeSampleEvent(id: string, toolId = "t1"): ProductEvent {
  return {
    id,
    toolId,
    toolName: "Linear",
    toolDomain: "linear.app",
    type: "feature",
    title: `Update ${id}`,
    summary: `Summary ${id}`,
    occurredAt: "2026-11-25T00:00:00Z",
    timePrecision: "occurred",
    sources: [{ label: "Changelog", url: `https://linear.app/changelog#${id}` }],
  };
}

// ---------------------------------------------------------------------------
// 1. /api/session { user, owner } contract & X-Toolbox-Account header binding
// ---------------------------------------------------------------------------
test("fetchSession handles { user, owner } with active owner and null owner", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          user: { id: "user-a", name: "Alice", email: "alice@example.com" },
          owner: "user-a",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    const signedIn = await fetchSession();
    assert.equal(signedIn.owner, "user-a");
    assert.equal(signedIn.user?.id, "user-a");
    assert.equal(signedIn.user?.email, "alice@example.com");

    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ user: null, owner: null }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    const signedOut = await fetchSession();
    assert.equal(signedOut.owner, null);
    assert.equal(signedOut.user, null);

    // Even if user object is somehow stale, explicit owner: null means signed out
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ user: { id: "user-a" }, owner: null }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    const ownerNull = await fetchSession();
    assert.equal(ownerNull.owner, null);
    assert.equal(ownerNull.user, null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("every private endpoint sends X-Toolbox-Account header bound to originating account", async () => {
  const originalFetch = globalThis.fetch;
  accountGuard.resetForTesting();
  const seenHeaders: Array<{ url: string; method: string; account: string | null }> = [];

  try {
    const scope = accountGuard.activate("acct-A");
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seenHeaders.push({
        url: String(input),
        method: init?.method ?? "GET",
        account: headers.get(ACCOUNT_HEADER),
      });
      const urlStr = String(input);
      if (urlStr.startsWith("/api/feed")) {
        return new Response(JSON.stringify({ events: [], nextCursor: null }), { status: 200 });
      }
      if (urlStr.includes("/notes")) {
        if ((init?.method ?? "GET") === "GET") {
          return new Response(JSON.stringify({ notes: [] }), { status: 200 });
        }
        return new Response(
          JSON.stringify({ note: { id: "n1", toolId: "t1", body: "hi", version: 1 } }),
          { status: 200 }
        );
      }
      if (urlStr === "/api/tools" && init?.method === "POST") {
        return new Response(
          JSON.stringify({ tool: makeSampleTool("t1"), created: true }),
          { status: 201 }
        );
      }
      if (urlStr === "/api/tools") {
        return new Response(JSON.stringify({ tools: [] }), { status: 200 });
      }
      return new Response(
        JSON.stringify({ tool: makeSampleDetail("t1"), notes: [], events: [] }),
        { status: 200 }
      );
    }) as typeof fetch;

    const opts = { accountId: scope.accountId, epoch: scope.epoch };
    await fetchTools(opts);
    await createTool("https://linear.app", opts);
    await fetchToolDetail("t1", opts);
    await updateTool("t1", "POST", opts);
    await fetchToolNotes("t1", opts);
    await createToolNote("t1", "hello", opts);
    await updateToolNote("t1", { id: "n1", body: "updated", version: 1 }, opts);
    await deleteToolNote("t1", "n1", 2, opts);
    await fetchFeed({ type: "feature" }, opts);

    assert.equal(seenHeaders.length, 9);
    for (const entry of seenHeaders) {
      assert.equal(
        entry.account,
        "acct-A",
        `Expected ${ACCOUNT_HEADER}=acct-A on ${entry.method} ${entry.url}`
      );
    }

    // Calling private endpoint with wrong accountId fails closed BEFORE fetch
    const callsBefore = seenHeaders.length;
    await assert.rejects(
      () => fetchTools({ accountId: "acct-B" }),
      (err: unknown) => isAccountScopeError(err)
    );
    assert.equal(seenHeaders.length, callsBefore);
  } finally {
    globalThis.fetch = originalFetch;
    accountGuard.resetForTesting();
  }
});

// ---------------------------------------------------------------------------
// 2. Late fetch invalidation on sign-out & account switch
// ---------------------------------------------------------------------------
test("invalidating account scope aborts in-flight requests and rejects late responses", async () => {
  const originalFetch = globalThis.fetch;
  accountGuard.resetForTesting();

  try {
    const scopeA = accountGuard.activate("acct-A");
    let signalWasAborted = false;
    let resolveLateResponse!: (res: Response) => void;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      init?.signal?.addEventListener("abort", () => {
        signalWasAborted = true;
      });
      // Simulate a response that resolves late (even ignoring AbortSignal)
      return await new Promise<Response>((resolve) => {
        resolveLateResponse = resolve;
      });
    }) as typeof fetch;

    const inFlight = fetchTools({ accountId: scopeA.accountId, epoch: scopeA.epoch });

    // User signs out while fetch is in-flight
    accountGuard.invalidate(null, "sign-out");
    assert.equal(signalWasAborted, true, "AbortSignal must fire immediately on invalidate");

    // Late response arrives AFTER logout — client must still reject as stale
    resolveLateResponse(
      new Response(JSON.stringify({ tools: [makeSampleTool("secret-tool")] }), {
        status: 200,
      })
    );

    await assert.rejects(inFlight, (err: unknown) => isAccountScopeError(err));
  } finally {
    globalThis.fetch = originalFetch;
    accountGuard.resetForTesting();
  }
});

// ---------------------------------------------------------------------------
// 3. 409 Account Mismatch vs 409 Note Version Conflict distinction
// ---------------------------------------------------------------------------
test("distinguishes 409 ACCOUNT_MISMATCH from 409 NOTE_VERSION_CONFLICT cleanly", async () => {
  const originalFetch = globalThis.fetch;
  accountGuard.resetForTesting();
  const mismatchNotifications: Array<{ accountId: string; status: number }> = [];

  try {
    setAccountMismatchHandler((accountId, err) => {
      mismatchNotifications.push({ accountId, status: err.status });
    });

    const scope = accountGuard.activate("acct-A");

    // Case A: 409 Note Version Conflict on PATCH /notes (includes `note` object)
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          error: "Version conflict",
          note: {
            id: "note-1",
            toolId: "tool-1",
            body: "Server version 2",
            version: 2,
            updatedAt: "2026-11-26T12:00:00Z",
          },
        }),
        { status: 409, headers: { "Content-Type": "application/json" } }
      )) as typeof fetch;

    let versionErr: unknown = null;
    try {
      await updateToolNote(
        "tool-1",
        { id: "note-1", body: "My offline edit", version: 1 },
        { accountId: scope.accountId, epoch: scope.epoch }
      );
    } catch (e) {
      versionErr = e;
    }

    assert.ok(isNoteVersionConflictError(versionErr));
    assert.equal(isAccountMismatchError(versionErr), false);
    assert.equal(mismatchNotifications.length, 0, "Version conflict must NOT trigger account mismatch handler");

    const extracted = extractConflictNote(versionErr, "tool-1");
    assert.equal(extracted?.id, "note-1");
    assert.equal(extracted?.version, 2);
    assert.equal(extracted?.body, "Server version 2");

    // Case B: 409 Account Mismatch on PATCH /notes (no `note` payload; owner != X-Toolbox-Account)
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "Account mismatch" }), {
        status: 409,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    let noteMismatchErr: unknown = null;
    try {
      await updateToolNote(
        "tool-1",
        { id: "note-1", body: "My edit", version: 1 },
        { accountId: scope.accountId, epoch: scope.epoch }
      );
    } catch (e) {
      noteMismatchErr = e;
    }

    assert.ok(isAccountMismatchError(noteMismatchErr));
    assert.equal(isNoteVersionConflictError(noteMismatchErr), false);
    assert.equal(extractConflictNote(noteMismatchErr, "tool-1"), null);
    assert.equal(mismatchNotifications.length, 1);
    assert.equal(mismatchNotifications[0].accountId, "acct-A");

    // Case C: 409 Account Mismatch on GET /api/tools (non-note endpoint)
    let toolsMismatchErr: unknown = null;
    try {
      await fetchTools({ accountId: scope.accountId, epoch: scope.epoch });
    } catch (e) {
      toolsMismatchErr = e;
    }
    assert.ok(isAccountMismatchError(toolsMismatchErr));
    assert.equal(mismatchNotifications.length, 2);

    // Case D: 401 Unauthorized triggers unauthorized handler
    const unauthCalls: string[] = [];
    setUnauthorizedHandler((accountId) => unauthCalls.push(accountId));
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "Sign in required" }), { status: 401 })) as typeof fetch;

    await assert.rejects(
      () => fetchFeed({}, { accountId: scope.accountId, epoch: scope.epoch }),
      (err: unknown) => isUnauthorizedError(err)
    );
    assert.deepEqual(unauthCalls, ["acct-A"]);
  } finally {
    setAccountMismatchHandler(null);
    setUnauthorizedHandler(null);
    globalThis.fetch = originalFetch;
    accountGuard.resetForTesting();
  }
});

// ---------------------------------------------------------------------------
// 4. IndexedDB write gating: stale requests cannot repopulate after logout / switch
// ---------------------------------------------------------------------------
test("IndexedDB write guard blocks stale writes after sign-out and cross-tab account switch while preserving single-user offline writes", async () => {
  const prevIDB = globalThis.indexedDB;
  const prevKeyRange = globalThis.IDBKeyRange;
  const mem = createMemoryIndexedDB();
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = mem.factory;
  (globalThis as unknown as { IDBKeyRange: unknown }).IDBKeyRange = FakeIDBKeyRange;
  resetOfflineDbForTesting();
  accountGuard.resetForTesting();

  try {
    // Active Account A writes normally (offline single-user behavior preserved)
    const scopeA = accountGuard.activate("user-A");
    const toolA = makeSampleTool("tool-a");
    assert.equal(
      await replaceCatalogTools("user-A", [toolA], "2026-11-26T10:00:00Z", {
        epoch: scopeA.epoch,
      }),
      true
    );
    assert.ok(
      await writeCachedDetail("user-A", "tool-a", makeSampleDetail("tool-a"), [], {
        epoch: scopeA.epoch,
      })
    );
    assert.ok(
      await writeCachedNotes(
        "user-A",
        "tool-a",
        [{ id: "n1", toolId: "tool-a", body: "private note", version: 1, createdAt: "", updatedAt: "" }],
        { epoch: scopeA.epoch }
      )
    );
    assert.ok(
      await writeCachedFeed("user-A", [makeSampleEvent("e1", "tool-a")], "cursor-1", {
        epoch: scopeA.epoch,
      })
    );
    const pendingA: PendingImportItem = {
      key: "user-A::https://offline.app",
      userId: "user-A",
      rawUrl: "https://offline.app",
      canonicalUrl: "https://offline.app",
      domain: "offline.app",
      status: "pending",
      createdAt: "2026-11-26T10:00:00Z",
    };
    assert.equal(await putPendingImport(pendingA, { epoch: scopeA.epoch }), true);
    const draftA: NoteDraft = {
      key: "user-A::tool-a::new",
      userId: "user-A",
      toolId: "tool-a",
      noteId: "new",
      body: "offline draft",
      updatedAt: "2026-11-26T10:00:00Z",
    };
    assert.equal(await putNoteDraft(draftA, { epoch: scopeA.epoch }), true);

    assert.equal((await readCatalogTools("user-A")).length, 1);
    assert.equal((await listPendingImports("user-A")).length, 1);
    assert.equal((await listNoteDrafts("user-A")).length, 1);

    // Sign-out: invalidate FIRST, then clearUserOfflineData
    accountGuard.invalidate(null, "sign-out");
    await clearUserOfflineData("user-A");

    // Verify all Account A data was cleared
    assert.deepEqual(await readCatalogTools("user-A"), []);
    assert.equal(await readCachedDetail("user-A", "tool-a"), null);
    assert.equal(await readCachedNotes("user-A", "tool-a"), null);
    assert.equal(await readCachedFeed("user-A"), null);
    assert.equal(await readSyncMeta("user-A"), null);
    assert.deepEqual(await listPendingImports("user-A"), []);
    assert.deepEqual(await listNoteDrafts("user-A"), []);

    // Now simulate stale in-flight continuations trying to write back to IndexedDB after logout
    assert.equal(
      await replaceCatalogTools("user-A", [toolA], "2026-11-26T11:00:00Z", {
        epoch: scopeA.epoch,
      }),
      false
    );
    assert.equal(await upsertCatalogTool("user-A", toolA, { epoch: scopeA.epoch }), false);
    assert.equal(
      await writeCachedDetail("user-A", "tool-a", makeSampleDetail("tool-a"), [], {
        epoch: scopeA.epoch,
      }),
      null
    );
    assert.equal(await writeCachedNotes("user-A", "tool-a", [], { epoch: scopeA.epoch }), null);
    assert.equal(
      await writeCachedFeed("user-A", [makeSampleEvent("e2")], null, { epoch: scopeA.epoch }),
      null
    );
    assert.equal(await putPendingImport(pendingA, { epoch: scopeA.epoch }), false);
    assert.equal(await putNoteDraft(draftA, { epoch: scopeA.epoch }), false);
    assert.equal(
      await writeSyncMeta(
        {
          userId: "user-A",
          status: "error",
          cachedCount: 0,
          totalCount: null,
          lastSyncedAt: null,
          lastError: "stale error",
        },
        { epoch: scopeA.epoch }
      ),
      false
    );

    // IndexedDB must remain completely empty for user-A
    assert.deepEqual(await readCatalogTools("user-A"), []);
    assert.equal(await readCachedDetail("user-A", "tool-a"), null);
    assert.equal(await readCachedFeed("user-A"), null);
    assert.equal(await readSyncMeta("user-A"), null);
    assert.deepEqual(await listPendingImports("user-A"), []);
    assert.deepEqual(await listNoteDrafts("user-A"), []);

    // Switch to Account B: stale writes for Account A still blocked, Account B writes succeed
    const scopeB = accountGuard.activate("user-B");
    assert.equal(await upsertCatalogTool("user-A", toolA), false);
    assert.equal(
      await upsertCatalogTool("user-B", makeSampleTool("tool-b"), { epoch: scopeB.epoch }),
      true
    );
    assert.deepEqual(await readCatalogTools("user-A"), []);
    assert.equal((await readCatalogTools("user-B")).length, 1);
  } finally {
    resetOfflineDbForTesting();
    accountGuard.resetForTesting();
    (globalThis as unknown as { indexedDB: unknown }).indexedDB = prevIDB;
    (globalThis as unknown as { IDBKeyRange: unknown }).IDBKeyRange = prevKeyRange;
  }
});

// ---------------------------------------------------------------------------
// 5. Cross-tab AccountBroadcaster (BroadcastChannel + localStorage fallback)
// ---------------------------------------------------------------------------
test("AccountBroadcaster propagates sign-out and account switch across tabs and ignores self", () => {
  type Listener = (evt: MessageEvent) => void;
  const busListeners = new Set<{ id: number; fn: Listener }>();
  let nextBusId = 1;

  const makeMockChannel = () => {
    const id = nextBusId++;
    const localListeners = new Set<Listener>();
    return {
      postMessage(data: unknown) {
        for (const entry of busListeners) {
          if (entry.id !== id) {
            entry.fn({ data } as MessageEvent);
          }
        }
      },
      addEventListener(_type: string, fn: Listener) {
        localListeners.add(fn);
        busListeners.add({ id, fn });
      },
      removeEventListener(_type: string, fn: Listener) {
        localListeners.delete(fn);
        for (const entry of busListeners) {
          if (entry.id === id && entry.fn === fn) busListeners.delete(entry);
        }
      },
      close() {
        for (const entry of Array.from(busListeners)) {
          if (entry.id === id) busListeners.delete(entry);
        }
      },
    } as unknown as BroadcastChannel;
  };

  const tab1Events: AccountBroadcastEvent[] = [];
  const tab2Events: AccountBroadcastEvent[] = [];

  const tab1 = createAccountBroadcaster((e) => tab1Events.push(e), {
    senderId: "tab-1",
    channelFactory: makeMockChannel,
    targetWindow: null,
  });
  const tab2 = createAccountBroadcaster((e) => tab2Events.push(e), {
    senderId: "tab-2",
    channelFactory: makeMockChannel,
    targetWindow: null,
  });

  tab1.publishSignOut("user-A");
  assert.equal(tab1Events.length, 0, "Sender must not receive its own broadcast");
  assert.equal(tab2Events.length, 1);
  assert.equal(tab2Events[0].type, "SIGN_OUT");
  assert.equal(tab2Events[0].previousAccountId, "user-A");

  tab2.publishAccountSwitch("user-B", "user-A");
  assert.equal(tab1Events.length, 1);
  assert.equal(tab1Events[0].type, "ACCOUNT_SWITCH");
  assert.equal(
    tab1Events[0].type === "ACCOUNT_SWITCH" ? tab1Events[0].accountId : null,
    "user-B"
  );

  tab1.close();
  tab2.close();

  // Also test localStorage `storage` event fallback when BroadcastChannel is unavailable
  const fallbackEvents: AccountBroadcastEvent[] = [];
  const storageHandlers: Array<(e: StorageEvent) => void> = [];
  const fakeWindow = {
    addEventListener(_type: string, fn: EventListener) {
      storageHandlers.push(fn as (e: StorageEvent) => void);
    },
    removeEventListener() {
      storageHandlers.length = 0;
    },
    localStorage: {
      setItem() {},
      getItem: () => null,
      removeItem() {},
      clear() {},
      key: () => null,
      length: 0,
    },
  };

  const tabFallback = createAccountBroadcaster((e) => fallbackEvents.push(e), {
    senderId: "tab-fallback",
    channelFactory: () => null,
    targetWindow: fakeWindow as unknown as Window,
  });

  assert.equal(storageHandlers.length, 1);
  storageHandlers[0]({
    key: ACCOUNT_EVENT_STORAGE_KEY,
    newValue: JSON.stringify({
      type: "SIGN_OUT",
      previousAccountId: "user-A",
      senderId: "other-tab",
      ts: 12345,
    }),
  } as StorageEvent);

  assert.equal(fallbackEvents.length, 1);
  assert.equal(fallbackEvents[0].type, "SIGN_OUT");
  tabFallback.close();
});

// ---------------------------------------------------------------------------
// 6. Feed pagination merge fix (no stale closure dropping earlier pages)
// ---------------------------------------------------------------------------
test("mergeFeedEvents accumulates multi-page pagination without stale closure data loss and deduplicates", () => {
  const page1 = Array.from({ length: 30 }, (_, i) => makeSampleEvent(`ev-${i + 1}`));
  const page2 = [
    makeSampleEvent("ev-30"), // overlap from cursor boundary
    ...Array.from({ length: 30 }, (_, i) => makeSampleEvent(`ev-${i + 31}`)),
  ];
  const page3 = Array.from({ length: 15 }, (_, i) => makeSampleEvent(`ev-${i + 61}`));

  let cached = mergeFeedEvents([], page1, true);
  assert.equal(cached.length, 30);

  cached = mergeFeedEvents(cached, page2, false);
  assert.equal(cached.length, 60);
  assert.equal(cached[0].id, "ev-1");
  assert.equal(cached[59].id, "ev-60");

  cached = mergeFeedEvents(cached, page3, false);
  assert.equal(cached.length, 75);
  assert.equal(cached[0].id, "ev-1");
  assert.equal(cached[74].id, "ev-75");

  // Reset replaces stream cleanly
  const reset = mergeFeedEvents(cached, page1.slice(0, 5), true);
  assert.equal(reset.length, 5);
});

// ---------------------------------------------------------------------------
// 7. Bounded bulk import & pending queue sync (concurrency, partial failures,
//    finally guarantee, single session verification, no per-item directory read)
// ---------------------------------------------------------------------------
test("runBoundedImport enforces bounded concurrency, isolates per-item failures, and always runs finally", async () => {
  const items = Array.from({ length: 12 }, (_, i) => `https://tool-${i}.app`);
  let active = 0;
  let maxActive = 0;
  let finallyCount = 0;

  const outcome = await runBoundedImport(
    items,
    async (url, idx) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      try {
        await new Promise((r) => setTimeout(r, 5));
        if (idx === 2 || idx === 7) {
          throw new Error(`Simulated failure for ${url}`);
        }
        return { url, ok: true };
      } finally {
        active -= 1;
      }
    },
    {
      concurrency: 3,
      onItemFinally: () => {
        finallyCount += 1;
      },
    }
  );

  assert.ok(maxActive <= 3, `Expected max concurrency <= 3, got ${maxActive}`);
  assert.equal(outcome.stoppedEarly, false);
  assert.equal(outcome.completedCount, 10);
  assert.equal(outcome.failedCount, 2);
  assert.equal(outcome.abortedCount, 0);
  assert.equal(finallyCount, 12, "onItemFinally must fire for every item including failures");
  assert.equal(outcome.results[2].status, "rejected");
  assert.equal(outcome.results[7].status, "rejected");
  assert.equal(outcome.results[11].status, "fulfilled");
});

test("syncPendingImportsQueue verifies session ONCE, never refetches catalog per item, isolates failures, and stops on account mismatch", async () => {
  const pendingItems: PendingImportItem[] = Array.from({ length: 6 }, (_, i) => ({
    key: `user-A::https://p${i}.app`,
    userId: "user-A",
    rawUrl: `https://p${i}.app`,
    canonicalUrl: `https://p${i}.app`,
    domain: `p${i}.app`,
    status: "pending",
    createdAt: `2026-11-26T10:0${i}:00Z`,
  }));
  // Include a foreign account record defensively to verify strict filtering
  pendingItems.push({
    key: "user-B::https://foreign.app",
    userId: "user-B",
    rawUrl: "https://foreign.app",
    canonicalUrl: "https://foreign.app",
    domain: "foreign.app",
    status: "pending",
    createdAt: "2026-11-26T10:09:00Z",
  });

  let sessionCheckCount = 0;
  let loadItemsCount = 0;
  const succeededUrls: string[] = [];
  const failedUrls: string[] = [];

  const res = await syncPendingImportsQueue({
    accountId: "user-A",
    concurrency: 2,
    verifySessionOnce: async () => {
      sessionCheckCount += 1;
      return true;
    },
    loadItems: async () => {
      loadItemsCount += 1;
      return pendingItems;
    },
    isCurrent: () => true,
    isAuthOrScopeError: (err) => isAccountMismatchError(err) || isAccountScopeError(err),
    onItemSyncing: async () => {},
    submitItem: async (item) => {
      await new Promise((r) => setTimeout(r, 3));
      if (item.canonicalUrl === "https://p2.app") {
        throw new ApiError("Server 503", 503);
      }
      return makeSampleTool(item.domain);
    },
    onItemSucceeded: async (item) => {
      succeededUrls.push(item.canonicalUrl);
    },
    onItemFailed: async (item) => {
      failedUrls.push(item.canonicalUrl);
    },
  });

  assert.equal(sessionCheckCount, 1, "Must verify session ONCE for the whole queue, not per item");
  assert.equal(loadItemsCount, 1, "Must read pending list ONCE, not per item");
  assert.equal(res.processed, 6, "Must filter out foreign account items");
  assert.equal(res.succeeded, 5);
  assert.equal(res.failed, 1);
  assert.deepEqual(failedUrls, ["https://p2.app"]);
  assert.equal(succeededUrls.includes("https://foreign.app"), false);

  // Now verify mid-queue 409 ACCOUNT_MISMATCH stops remaining items immediately
  // without marking them failed or submitting to the wrong account!
  const submittedDuringSwitch: string[] = [];
  const failedDuringSwitch: string[] = [];
  let mismatchTriggered = false;

  const switchItems = pendingItems.filter((p) => p.userId === "user-A");
  const res2 = await syncPendingImportsQueue({
    accountId: "user-A",
    concurrency: 1,
    verifySessionOnce: async () => true,
    loadItems: async () => switchItems,
    isCurrent: () => !mismatchTriggered,
    isAuthOrScopeError: (err) => isAccountMismatchError(err),
    onItemSyncing: async () => {},
    submitItem: async (item) => {
      submittedDuringSwitch.push(item.canonicalUrl);
      if (submittedDuringSwitch.length === 2) {
        mismatchTriggered = true;
        throw new ApiError("Account mismatch", 409, { error: "Account mismatch" }, {
          code: "ACCOUNT_MISMATCH",
          accountId: "user-A",
        });
      }
      return makeSampleTool(item.domain);
    },
    onItemSucceeded: async () => {},
    onItemFailed: async (item) => {
      failedDuringSwitch.push(item.canonicalUrl);
    },
  });

  assert.equal(res2.stoppedEarly, true);
  assert.equal(submittedDuringSwitch.length, 2, "Must stop dispatching remaining items immediately");
  assert.deepEqual(
    failedDuringSwitch,
    [],
    "Account mismatch must NOT mark pending items as failed"
  );
});

// ---------------------------------------------------------------------------
// 8. Service Worker (public/sw.js): private thumbnail cache clearing &
//    non-repopulation by in-flight image fetches after logout / account switch
// ---------------------------------------------------------------------------
test("public/sw.js clears private thumbnail cache and blocks in-flight fetches from repopulating after sign-out", async () => {
  const swSource = fs.readFileSync(
    path.resolve(process.cwd(), "public/sw.js"),
    "utf8"
  );

  // In-memory CacheStorage mock
  const cacheMap = new Map<string, Map<string, Response>>();
  const cachesMock = {
    async open(name: string) {
      let store = cacheMap.get(name);
      if (!store) {
        store = new Map<string, Response>();
        cacheMap.set(name, store);
      }
      return {
        async match(req: Request | string) {
          const key = typeof req === "string" ? req : req.url;
          const found = store!.get(key);
          return found ? found.clone() : undefined;
        },
        async put(req: Request | string, res: Response) {
          const key = typeof req === "string" ? req : req.url;
          store!.set(key, res.clone());
        },
        async delete(req: Request | string) {
          const key = typeof req === "string" ? req : req.url;
          return store!.delete(key);
        },
        async keys() {
          return Array.from(store!.keys()).map((url) => ({ url }));
        },
        async addAll(urls: string[]) {
          for (const u of urls) {
            store!.set(`https://toolbox.test${u}`, new Response("shell", { status: 200 }));
          }
        },
      };
    },
    async delete(name: string) {
      return cacheMap.delete(name);
    },
    async keys() {
      return Array.from(cacheMap.keys());
    },
  };

  const listeners = new Map<string, Array<(e: unknown) => void>>();
  let resolveSlowImage!: (res: Response) => void;
  const fetchMock = async (req: Request | string) => {
    const url = typeof req === "string" ? req : req.url;
    if (url.includes("slow-private-thumb.png")) {
      return await new Promise<Response>((resolve) => {
        resolveSlowImage = resolve;
      });
    }
    return new Response(`body:${url}`, { status: 200 });
  };

  const selfMock = {
    location: { origin: "https://toolbox.test" },
    skipWaiting: async () => {},
    clients: { claim: async () => {} },
    addEventListener(type: string, fn: (e: unknown) => void) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
    },
  };

  const sandbox = {
    self: selfMock,
    caches: cachesMock,
    fetch: fetchMock,
    URL,
    Response,
    Promise,
    Set,
  };

  vm.runInNewContext(swSource, sandbox);

  const triggerMessage = async (data: Record<string, unknown>) => {
    const waits: Promise<unknown>[] = [];
    let ack: unknown = null;
    for (const fn of listeners.get("message") ?? []) {
      fn({
        data,
        ports: [{ postMessage: (msg: unknown) => { ack = msg; } }],
        waitUntil: (p: Promise<unknown>) => waits.push(p),
      });
    }
    await Promise.all(waits);
    return ack;
  };

  const triggerFetch = (req: {
    url: string;
    method?: string;
    destination?: string;
    mode?: string;
  }): Promise<Response> | null => {
    const responded: Array<Promise<Response>> = [];
    for (const fn of listeners.get("fetch") ?? []) {
      fn({
        request: {
          method: req.method ?? "GET",
          url: req.url,
          destination: req.destination ?? "",
          mode: req.mode ?? "cors",
        },
        respondWith: (p: Promise<Response>) => {
          responded.push(p);
        },
      });
    }
    return responded[0] ?? null;
  };

  // 1. /api/* is never intercepted
  assert.equal(
    triggerFetch({ url: "https://toolbox.test/api/tools" }),
    null,
    "SW must never intercept /api/* requests"
  );

  // 2. Activate Account A, cache a normal thumb & a /tools/123 shell page
  await triggerMessage({ type: "ACCOUNT_ACTIVE", accountId: "acct-A" });
  const thumb1Res = await triggerFetch({
    url: "https://cdn.example.com/tool-a.png",
    destination: "image",
  });
  assert.equal(thumb1Res?.status, 200);
  // Wait microtasks for async cache.put
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cacheMap.get("toolbox-thumbs-v1")?.has("https://cdn.example.com/tool-a.png"), true);

  await triggerFetch({
    url: "https://toolbox.test/tools/secret-tool-1",
    mode: "navigate",
  });
  await triggerFetch({
    url: "https://toolbox.test/",
    mode: "navigate",
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(
    cacheMap.get("toolbox-shell-v1")?.has("https://toolbox.test/tools/secret-tool-1"),
    true
  );

  // 3. Start an in-flight slow thumbnail fetch BEFORE sign-out
  const slowFetchPromise = triggerFetch({
    url: "https://cdn.example.com/slow-private-thumb.png",
    destination: "image",
  });
  assert.ok(slowFetchPromise);

  // 4. Sign out while slow thumbnail fetch is still in-flight!
  await triggerMessage({
    type: "CLEAR_PRIVATE_CACHES",
    reason: "signout",
    suspend: true,
  });

  assert.equal(cacheMap.has("toolbox-thumbs-v1"), false, "Thumbnail cache must be deleted on sign-out");
  assert.equal(
    cacheMap.get("toolbox-shell-v1")?.has("https://toolbox.test/tools/secret-tool-1"),
    false,
    "/tools/* shell entries must be purged on sign-out"
  );
  assert.equal(
    cacheMap.get("toolbox-shell-v1")?.has("https://toolbox.test/"),
    true,
    "Public root app shell should remain cached"
  );

  // 5. Slow thumbnail resolves AFTER sign-out — MUST NOT repopulate toolbox-thumbs-v1!
  resolveSlowImage(new Response("secret-image-bytes", { status: 200 }));
  await slowFetchPromise;
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(
    cacheMap.has("toolbox-thumbs-v1"),
    false,
    "Stale in-flight image fetch MUST NOT repopulate thumbnail cache after sign-out"
  );

  // 6. Account switch A -> B clears A's thumbnails cleanly
  await triggerMessage({ type: "ACCOUNT_ACTIVE", accountId: "acct-A" });
  await triggerFetch({ url: "https://cdn.example.com/a-only.png", destination: "image" });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(cacheMap.get("toolbox-thumbs-v1")?.has("https://cdn.example.com/a-only.png"), true);

  await triggerMessage({ type: "ACCOUNT_ACTIVE", accountId: "acct-B" });
  assert.equal(
    cacheMap.has("toolbox-thumbs-v1"),
    false,
    "Switching ACCOUNT_ACTIVE from A to B must purge A's thumbnails"
  );
});
