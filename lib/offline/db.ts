import type {
  NoteDraft,
  PendingImportItem,
  ProductEvent,
  SyncMeta,
  ToolDetail,
  ToolNote,
  ToolSummary,
} from "@/lib/types";
import { accountGuard } from "./account-guard.ts";

export interface DbWriteOptions {
  epoch?: number;
}

const DB_NAME = "toolbox_offline_v1";
const DB_VERSION = 1;

const STORES = {
  catalog: "catalog",
  details: "details",
  notes: "notes",
  feed: "feed",
  syncMeta: "syncMeta",
  pendingImports: "pendingImports",
  noteDrafts: "noteDrafts",
} as const;

interface CatalogRecord {
  key: string;
  userId: string;
  tool: ToolSummary;
}

export interface CachedDetailRecord {
  key: string;
  userId: string;
  toolId: string;
  detail: ToolDetail;
  events: ProductEvent[];
  cachedAt: string;
}

export interface CachedNotesRecord {
  key: string;
  userId: string;
  toolId: string;
  notes: ToolNote[];
  cachedAt: string;
}

export interface CachedFeedRecord {
  userId: string;
  events: ProductEvent[];
  nextCursor: string | null;
  cachedAt: string;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

// ---------------------------------------------------------------------------
// Removal records. A bookmark the server confirmed as removed must not come
// back from IndexedDB when local cleanup fails (quota, blocked transaction,
// closed connection). The record lives outside IndexedDB so it survives that
// failure, hides the tool from cached reads, and is retried on the next load.
// ---------------------------------------------------------------------------
export const REMOVED_KEY_PREFIX = "toolbox:removed-tools:";
const memoryRemoved = new Map<string, Set<string>>();

function removalStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> | null {
  try {
    const candidate =
      typeof window !== "undefined" ? window.localStorage : globalThis.localStorage;
    return candidate ?? null;
  } catch {
    return null;
  }
}

export function readRemovedToolIds(userId: string): Set<string> {
  const ids = new Set(memoryRemoved.get(userId) ?? []);
  try {
    const raw = removalStorage()?.getItem(REMOVED_KEY_PREFIX + userId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed)) {
      for (const id of parsed) if (typeof id === "string") ids.add(id);
    }
  } catch {
    // Unreadable storage falls back to this session's memory.
  }
  return ids;
}

function writeRemovedToolIds(userId: string, ids: Set<string>) {
  if (ids.size) memoryRemoved.set(userId, new Set(ids));
  else memoryRemoved.delete(userId);
  try {
    const storage = removalStorage();
    if (ids.size) storage?.setItem(REMOVED_KEY_PREFIX + userId, JSON.stringify([...ids]));
    else storage?.removeItem(REMOVED_KEY_PREFIX + userId);
  } catch {
    // Memory copy still applies for this session.
  }
}

function markToolRemoved(userId: string, toolId: string) {
  const ids = readRemovedToolIds(userId);
  ids.add(toolId);
  writeRemovedToolIds(userId, ids);
}

function unmarkToolsRemoved(userId: string, toolIds?: Iterable<string>) {
  if (!toolIds) {
    writeRemovedToolIds(userId, new Set());
    return;
  }
  const ids = readRemovedToolIds(userId);
  for (const id of toolIds) ids.delete(id);
  writeRemovedToolIds(userId, ids);
}

function getIndexedDb(): IDBFactory | null {
  if (typeof window !== "undefined" && typeof window.indexedDB !== "undefined") {
    return window.indexedDB;
  }
  if (typeof globalThis !== "undefined" && typeof globalThis.indexedDB !== "undefined") {
    return globalThis.indexedDB;
  }
  return null;
}

function getKeyRange(): typeof IDBKeyRange {
  if (typeof window !== "undefined" && typeof window.IDBKeyRange !== "undefined") {
    return window.IDBKeyRange;
  }
  return globalThis.IDBKeyRange;
}

export function resetOfflineDbForTesting(): void {
  dbPromise = null;
}

function openDb(): Promise<IDBDatabase | null> {
  const idb = getIndexedDb();
  if (!idb) return Promise.resolve(null);
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve) => {
    try {
      const request = idb.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const db = request.result;

        if (!db.objectStoreNames.contains(STORES.catalog)) {
          const store = db.createObjectStore(STORES.catalog, { keyPath: "key" });
          store.createIndex("by_user", "userId", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.details)) {
          const store = db.createObjectStore(STORES.details, { keyPath: "key" });
          store.createIndex("by_user", "userId", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.notes)) {
          const store = db.createObjectStore(STORES.notes, { keyPath: "key" });
          store.createIndex("by_user", "userId", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.feed)) {
          db.createObjectStore(STORES.feed, { keyPath: "userId" });
        }

        if (!db.objectStoreNames.contains(STORES.syncMeta)) {
          db.createObjectStore(STORES.syncMeta, { keyPath: "userId" });
        }

        if (!db.objectStoreNames.contains(STORES.pendingImports)) {
          const store = db.createObjectStore(STORES.pendingImports, { keyPath: "key" });
          store.createIndex("by_user", "userId", { unique: false });
        }

        if (!db.objectStoreNames.contains(STORES.noteDrafts)) {
          const store = db.createObjectStore(STORES.noteDrafts, { keyPath: "key" });
          store.createIndex("by_user", "userId", { unique: false });
        }
      };

      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });

  return dbPromise;
}

function promisifyRequest<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function waitForTransaction(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
}

function deleteByUserIndex(
  store: IDBObjectStore,
  userId: string,
  keepToolIds?: ReadonlySet<string>
): Promise<void> {
  return new Promise((resolve, reject) => {
    const index = store.index("by_user");
    const request = index.openCursor(getKeyRange().only(userId));
    request.onsuccess = () => {
      const cursor = request.result;
      if (cursor) {
        const toolId = (cursor.value as { toolId?: unknown } | undefined)?.toolId;
        if (!keepToolIds || typeof toolId !== "string" || !keepToolIds.has(toolId)) {
          cursor.delete();
        }
        cursor.continue();
      } else {
        resolve();
      }
    };
    request.onerror = () => reject(request.error);
  });
}

/**
 * Guard helper ensuring stale async continuations from a signed-out or switched
 * account can NEVER open a write transaction and repopulate IndexedDB.
 */
async function openDbForAccountWrite(
  userId: string,
  opts?: DbWriteOptions
): Promise<IDBDatabase | null> {
  if (!accountGuard.canWriteToStorage(userId, opts?.epoch)) {
    return null;
  }
  const db = await openDb();
  if (!db) return null;
  // Re-verify synchronously after awaiting openDb() before opening any readwrite tx
  if (!accountGuard.canWriteToStorage(userId, opts?.epoch)) {
    return null;
  }
  return db;
}

export async function readCatalogTools(userId: string): Promise<ToolSummary[]> {
  const db = await openDb();
  if (!db) return [];
  const tx = db.transaction(STORES.catalog, "readonly");
  const index = tx.objectStore(STORES.catalog).index("by_user");
  const records = (await promisifyRequest(
    index.getAll(getKeyRange().only(userId))
  )) as CatalogRecord[];
  const removed = readRemovedToolIds(userId);
  return records
    .map((r) => r.tool)
    .filter((tool) => !removed.has(tool.id))
    .sort((a, b) => Date.parse(b.collectedAt || "") - Date.parse(a.collectedAt || ""));
}

/**
 * Atomically replaces the user's cached catalog after a complete snapshot download,
 * ensuring deleted items are removed and partial failures never corrupt existing cache.
 */
export async function replaceCatalogTools(
  userId: string,
  tools: ToolSummary[],
  syncedAt: string,
  opts?: DbWriteOptions & { isCurrent?: () => boolean }
): Promise<boolean> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db || opts?.isCurrent?.() === false) return false;

  const tx = db.transaction(
    [STORES.catalog, STORES.syncMeta, STORES.details, STORES.notes],
    "readwrite"
  );
  const catalogStore = tx.objectStore(STORES.catalog);
  const metaStore = tx.objectStore(STORES.syncMeta);
  const keep = new Set(tools.map((tool) => tool.id));

  // A complete snapshot is authoritative: details and private notes of tools
  // that are no longer saved (removed elsewhere) leave the device with it.
  await Promise.all([
    deleteByUserIndex(catalogStore, userId),
    deleteByUserIndex(tx.objectStore(STORES.details), userId, keep),
    deleteByUserIndex(tx.objectStore(STORES.notes), userId, keep),
  ]);

  if (opts?.isCurrent?.() === false || !accountGuard.canWriteToStorage(userId, opts?.epoch)) {
    try {
      tx.abort();
    } catch {
      // ignore if already finished
    }
    return false;
  }

  for (const tool of tools) {
    const record: CatalogRecord = {
      key: `${userId}::${tool.id}`,
      userId,
      tool,
    };
    catalogStore.put(record);
  }

  const meta: SyncMeta = {
    userId,
    status: "complete",
    cachedCount: tools.length,
    totalCount: tools.length,
    lastSyncedAt: syncedAt,
    lastError: null,
  };
  metaStore.put(meta);

  await waitForTransaction(tx);
  if (opts?.isCurrent?.() === false) return false;
  // A newly saved membership supersedes its marker. Keep outstanding deletes
  // until their draft and feed cleanup also succeeds.
  unmarkToolsRemoved(userId, keep);
  return true;
}

export async function upsertCatalogTool(
  userId: string,
  tool: ToolSummary,
  opts?: DbWriteOptions
): Promise<boolean> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return false;
  const tx = db.transaction(STORES.catalog, "readwrite");
  tx.objectStore(STORES.catalog).put({
    key: `${userId}::${tool.id}`,
    userId,
    tool,
  } satisfies CatalogRecord);
  await waitForTransaction(tx);
  // Saved again (here or on another device): stop hiding it.
  unmarkToolsRemoved(userId, [tool.id]);
  return true;
}

export async function readSyncMeta(userId: string): Promise<SyncMeta | null> {
  const db = await openDb();
  if (!db) return null;
  const tx = db.transaction(STORES.syncMeta, "readonly");
  const res = (await promisifyRequest(
    tx.objectStore(STORES.syncMeta).get(userId)
  )) as SyncMeta | undefined;
  return res ?? null;
}

export async function writeSyncMeta(
  meta: SyncMeta,
  opts?: DbWriteOptions
): Promise<boolean> {
  const db = await openDbForAccountWrite(meta.userId, opts);
  if (!db) return false;
  const tx = db.transaction(STORES.syncMeta, "readwrite");
  tx.objectStore(STORES.syncMeta).put(meta);
  await waitForTransaction(tx);
  return true;
}

export async function readCachedDetail(
  userId: string,
  toolId: string
): Promise<CachedDetailRecord | null> {
  if (readRemovedToolIds(userId).has(toolId)) return null;
  const db = await openDb();
  if (!db) return null;
  const tx = db.transaction(STORES.details, "readonly");
  const res = (await promisifyRequest(
    tx.objectStore(STORES.details).get(`${userId}::${toolId}`)
  )) as CachedDetailRecord | undefined;
  return res ?? null;
}

export async function writeCachedDetail(
  userId: string,
  toolId: string,
  detail: ToolDetail,
  events: ProductEvent[],
  opts?: DbWriteOptions
): Promise<string | null> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return null;
  const cachedAt = new Date().toISOString();
  const tx = db.transaction(STORES.details, "readwrite");
  tx.objectStore(STORES.details).put({
    key: `${userId}::${toolId}`,
    userId,
    toolId,
    detail,
    events,
    cachedAt,
  } satisfies CachedDetailRecord);
  await waitForTransaction(tx);
  return cachedAt;
}

export async function readCachedNotes(
  userId: string,
  toolId: string
): Promise<CachedNotesRecord | null> {
  if (readRemovedToolIds(userId).has(toolId)) return null;
  const db = await openDb();
  if (!db) return null;
  const tx = db.transaction(STORES.notes, "readonly");
  const res = (await promisifyRequest(
    tx.objectStore(STORES.notes).get(`${userId}::${toolId}`)
  )) as CachedNotesRecord | undefined;
  return res ?? null;
}

export async function writeCachedNotes(
  userId: string,
  toolId: string,
  notes: ToolNote[],
  opts?: DbWriteOptions
): Promise<string | null> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return null;
  const cachedAt = new Date().toISOString();
  const tx = db.transaction(STORES.notes, "readwrite");
  tx.objectStore(STORES.notes).put({
    key: `${userId}::${toolId}`,
    userId,
    toolId,
    notes,
    cachedAt,
  } satisfies CachedNotesRecord);
  await waitForTransaction(tx);
  return cachedAt;
}

export async function readCachedFeed(userId: string): Promise<CachedFeedRecord | null> {
  const db = await openDb();
  if (!db) return null;
  const tx = db.transaction(STORES.feed, "readonly");
  const res = (await promisifyRequest(
    tx.objectStore(STORES.feed).get(userId)
  )) as CachedFeedRecord | undefined;
  return res ?? null;
}

export async function writeCachedFeed(
  userId: string,
  events: ProductEvent[],
  nextCursor: string | null,
  opts?: DbWriteOptions
): Promise<string | null> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return null;
  const cachedAt = new Date().toISOString();
  const tx = db.transaction(STORES.feed, "readwrite");
  tx.objectStore(STORES.feed).put({
    userId,
    events,
    nextCursor,
    cachedAt,
  } satisfies CachedFeedRecord);
  await waitForTransaction(tx);
  return cachedAt;
}

export async function listPendingImports(userId: string): Promise<PendingImportItem[]> {
  const db = await openDb();
  if (!db) return [];
  const tx = db.transaction(STORES.pendingImports, "readonly");
  const index = tx.objectStore(STORES.pendingImports).index("by_user");
  const items = (await promisifyRequest(
    index.getAll(getKeyRange().only(userId))
  )) as PendingImportItem[];
  return items.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}

export async function putPendingImport(
  item: PendingImportItem,
  opts?: DbWriteOptions
): Promise<boolean> {
  const db = await openDbForAccountWrite(item.userId, opts);
  if (!db) return false;
  const tx = db.transaction(STORES.pendingImports, "readwrite");
  tx.objectStore(STORES.pendingImports).put(item);
  await waitForTransaction(tx);
  return true;
}

export async function deletePendingImport(
  userId: string,
  canonicalUrl: string,
  opts?: DbWriteOptions
): Promise<boolean> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return false;
  const tx = db.transaction(STORES.pendingImports, "readwrite");
  tx.objectStore(STORES.pendingImports).delete(`${userId}::${canonicalUrl}`);
  await waitForTransaction(tx);
  return true;
}

export async function listNoteDrafts(userId: string, toolId?: string): Promise<NoteDraft[]> {
  const db = await openDb();
  if (!db) return [];
  const tx = db.transaction(STORES.noteDrafts, "readonly");
  const index = tx.objectStore(STORES.noteDrafts).index("by_user");
  const items = (await promisifyRequest(
    index.getAll(getKeyRange().only(userId))
  )) as NoteDraft[];
  return toolId ? items.filter((d) => d.toolId === toolId) : items;
}

export async function putNoteDraft(
  draft: NoteDraft,
  opts?: DbWriteOptions
): Promise<boolean> {
  const db = await openDbForAccountWrite(draft.userId, opts);
  if (!db) return false;
  const tx = db.transaction(STORES.noteDrafts, "readwrite");
  tx.objectStore(STORES.noteDrafts).put(draft);
  await waitForTransaction(tx);
  return true;
}

export async function deleteNoteDraft(
  userId: string,
  toolId: string,
  noteId: string,
  opts?: DbWriteOptions
): Promise<boolean> {
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return false;
  const tx = db.transaction(STORES.noteDrafts, "readwrite");
  tx.objectStore(STORES.noteDrafts).delete(`${userId}::${toolId}::${noteId}`);
  await waitForTransaction(tx);
  return true;
}

export async function countUnsyncedLocalWork(
  userId: string
): Promise<{ pendingImports: number; noteDrafts: number }> {
  const [imports, drafts] = await Promise.all([
    listPendingImports(userId),
    listNoteDrafts(userId),
  ]);
  return {
    pendingImports: imports.length,
    noteDrafts: drafts.length,
  };
}

/**
 * Clears all IndexedDB data belonging to a specific account (used on sign-out).
 * Intentionally bypasses active-account write gating because sign-out invalidates
 * in-flight work BEFORE calling clearUserOfflineData.
 */
export async function clearUserOfflineData(userId: string): Promise<void> {
  const db = await openDb();
  if (!db) return;
  const tx = db.transaction(
    [
      STORES.catalog,
      STORES.details,
      STORES.notes,
      STORES.feed,
      STORES.syncMeta,
      STORES.pendingImports,
      STORES.noteDrafts,
    ],
    "readwrite"
  );

  await Promise.all([
    deleteByUserIndex(tx.objectStore(STORES.catalog), userId),
    deleteByUserIndex(tx.objectStore(STORES.details), userId),
    deleteByUserIndex(tx.objectStore(STORES.notes), userId),
    deleteByUserIndex(tx.objectStore(STORES.pendingImports), userId),
    deleteByUserIndex(tx.objectStore(STORES.noteDrafts), userId),
  ]);

  tx.objectStore(STORES.feed).delete(userId);
  tx.objectStore(STORES.syncMeta).delete(userId);

  await waitForTransaction(tx);
  unmarkToolsRemoved(userId);
}

/**
 * Drops every cached trace of one tool for this account. The removal record is
 * written first and cleared only after IndexedDB confirms the delete, so a
 * failed cleanup can never bring a removed bookmark back.
 */
export async function forgetTool(
  userId: string,
  toolId: string,
  opts?: DbWriteOptions
): Promise<boolean> {
  if (!accountGuard.canWriteToStorage(userId, opts?.epoch)) return false;
  markToolRemoved(userId, toolId);
  const db = await openDbForAccountWrite(userId, opts);
  if (!db) return false;
  const stores = [STORES.catalog, STORES.details, STORES.notes];
  const tx = db.transaction([...stores, STORES.noteDrafts, STORES.feed], "readwrite");
  const key = `${userId}::${toolId}`;
  for (const store of stores) tx.objectStore(store).delete(key);
  tx.objectStore(STORES.noteDrafts).delete(
    getKeyRange().bound(key + "::", key + "::\uffff")
  );
  tx.objectStore(STORES.feed).delete(userId);
  await waitForTransaction(tx);
  unmarkToolsRemoved(userId, [toolId]);
  return true;
}

/** Retries cleanup for removals whose local delete failed earlier. */
export async function retryRemovedToolCleanup(
  userId: string,
  opts?: DbWriteOptions
): Promise<void> {
  for (const toolId of readRemovedToolIds(userId)) {
    await forgetTool(userId, toolId, opts).catch(() => false);
  }
}
