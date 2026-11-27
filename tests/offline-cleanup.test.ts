import assert from "node:assert/strict";
import test from "node:test";

import { accountGuard } from "../lib/offline/account-guard.ts";
import {
  forgetTool,
  readCachedDetail,
  readCachedNotes,
  readCatalogTools,
  readRemovedToolIds,
  replaceCatalogTools,
  resetOfflineDbForTesting,
  retryRemovedToolCleanup,
  upsertCatalogTool,
  writeCachedDetail,
  writeCachedNotes,
} from "../lib/offline/db.ts";
import type { ToolDetail, ToolSummary } from "../lib/types.ts";
import { FakeIDBKeyRange, createMemoryIndexedDB } from "./helpers/memory-idb.ts";

function tool(id: string): ToolSummary {
  return {
    id,
    name: `Tool ${id}`,
    domain: `${id}.app`,
    canonicalUrl: `https://${id}.app/`,
    aliases: [],
    tagline: null,
    summary: `Summary ${id}`,
    useCases: [],
    features: [],
    screenshotUrl: null,
    screenshotCapturedAt: null,
    links: { website: `https://${id}.app/` },
    community: { status: "ready", sampleCount: 0, positiveRate: null },
    enrichmentStatus: "ready",
    collectedAt: "2026-11-26T10:00:00Z",
  };
}

function detail(id: string): ToolDetail {
  return { ...tool(id), description: `Detail ${id}` } as ToolDetail;
}

function note(id: string, toolId: string) {
  return { id, toolId, body: `private ${id}`, version: 1, createdAt: "2026-11-26T10:00:00Z", updatedAt: "2026-11-26T10:00:00Z" };
}

// Installs a memory IndexedDB whose readwrite transactions can be made to throw,
// the way a quota error or a closing connection fails a real cleanup.
function installFixtures() {
  const prev = {
    indexedDB: globalThis.indexedDB,
    IDBKeyRange: globalThis.IDBKeyRange,
    localStorage: Object.getOwnPropertyDescriptor(globalThis, "localStorage"),
  };
  const mem = createMemoryIndexedDB();
  const control = { failWrites: false };
  const factory = {
    open() {
      const req = mem.factory.open();
      const db = req.result;
      const original = db.transaction.bind(db);
      db.transaction = ((stores: string | string[], mode: string) => {
        if (control.failWrites && mode === "readwrite") {
          throw new Error("QuotaExceededError (simulated)");
        }
        return original(stores, mode);
      }) as typeof db.transaction;
      return req;
    },
  };
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    value: {
      getItem: (k: string) => storage.get(k) ?? null,
      setItem: (k: string, v: string) => void storage.set(k, v),
      removeItem: (k: string) => void storage.delete(k),
    },
  });
  (globalThis as unknown as { indexedDB: unknown }).indexedDB = factory;
  (globalThis as unknown as { IDBKeyRange: unknown }).IDBKeyRange = FakeIDBKeyRange;
  resetOfflineDbForTesting();
  accountGuard.resetForTesting();
  return {
    mem,
    control,
    storage,
    restore() {
      (globalThis as unknown as { indexedDB: unknown }).indexedDB = prev.indexedDB;
      (globalThis as unknown as { IDBKeyRange: unknown }).IDBKeyRange = prev.IDBKeyRange;
      if (prev.localStorage) Object.defineProperty(globalThis, "localStorage", prev.localStorage);
      else delete (globalThis as { localStorage?: unknown }).localStorage;
      resetOfflineDbForTesting();
      accountGuard.resetForTesting();
    },
  };
}

test("a confirmed removal whose IndexedDB cleanup fails stays hidden and is cleaned on the next load", async () => {
  const fx = installFixtures();
  try {
    const { epoch } = accountGuard.activate("user-A");
    await replaceCatalogTools("user-A", [tool("keep"), tool("gone")], "2026-11-26T10:00:00Z", { epoch });
    await writeCachedDetail("user-A", "gone", detail("gone"), [], { epoch });
    await writeCachedNotes("user-A", "gone", [note("n1", "gone")], { epoch });

    fx.control.failWrites = true;
    await assert.rejects(forgetTool("user-A", "gone", { epoch }));

    // The removed bookmark must not come back from cache (offline reload).
    assert.deepEqual((await readCatalogTools("user-A")).map((t) => t.id), ["keep"]);
    assert.equal(await readCachedDetail("user-A", "gone"), null);
    assert.equal(await readCachedNotes("user-A", "gone"), null);
    assert.deepEqual([...readRemovedToolIds("user-A")], ["gone"]);
    // The record survives a new page (memory is gone, storage remains).
    assert.ok(fx.storage.has("toolbox:removed-tools:user-A"));

    fx.control.failWrites = false;
    await retryRemovedToolCleanup("user-A", { epoch });
    assert.equal(readRemovedToolIds("user-A").size, 0);
    assert.equal(fx.storage.has("toolbox:removed-tools:user-A"), false);
    const rows = [...fx.mem.stores.values()].flatMap((s) => [...s.rows.keys()]);
    assert.equal(rows.some((k) => k.includes("::gone")), false, "detail, notes and catalog rows purged");
  } finally {
    fx.restore();
  }
});

test("saving a removed tool again un-hides it, and records stay per account", async () => {
  const fx = installFixtures();
  try {
    const { epoch } = accountGuard.activate("user-A");
    await replaceCatalogTools("user-A", [tool("shared")], "2026-11-26T10:00:00Z", { epoch });
    fx.control.failWrites = true;
    await assert.rejects(forgetTool("user-A", "shared", { epoch }));
    fx.control.failWrites = false;

    assert.equal(readRemovedToolIds("user-B").size, 0, "another account is not affected");

    await upsertCatalogTool("user-A", tool("shared"), { epoch });
    assert.deepEqual((await readCatalogTools("user-A")).map((t) => t.id), ["shared"]);
    assert.equal(readRemovedToolIds("user-A").size, 0);
  } finally {
    fx.restore();
  }
});

test("a complete catalog snapshot drops cached details and notes of tools removed elsewhere", async () => {
  const fx = installFixtures();
  try {
    const { epoch } = accountGuard.activate("user-A");
    await replaceCatalogTools("user-A", [tool("a"), tool("b")], "2026-11-26T10:00:00Z", { epoch });
    for (const id of ["a", "b"]) {
      await writeCachedDetail("user-A", id, detail(id), [], { epoch });
      await writeCachedNotes("user-A", id, [note(`n-${id}`, id)], { epoch });
    }

    // "b" was removed on another device; the next full sync omits it.
    await replaceCatalogTools("user-A", [tool("a")], "2026-11-27T10:00:00Z", { epoch });

    assert.ok(await readCachedDetail("user-A", "a"));
    assert.ok(await readCachedNotes("user-A", "a"));
    assert.equal(await readCachedDetail("user-A", "b"), null);
    assert.equal(await readCachedNotes("user-A", "b"), null);
  } finally {
    fx.restore();
  }
});

test("a catalog request started before removal cannot restore its old bookmark", async () => {
  const fx = installFixtures();
  try {
    const { epoch } = accountGuard.activate("race-user");
    const snapshot = [tool("keep"), tool("removed")];
    await replaceCatalogTools("race-user", snapshot, "2026-11-27T10:00:00Z", { epoch });
    await forgetTool("race-user", "removed", { epoch });
    const wrote = await replaceCatalogTools("race-user", snapshot, "2026-11-27T10:00:01Z", {
      epoch, isCurrent: () => false,
    });
    assert.equal(wrote, false);
    assert.deepEqual((await readCatalogTools("race-user")).map(item => item.id), ["keep"]);
  } finally {
    fx.restore();
  }
});
