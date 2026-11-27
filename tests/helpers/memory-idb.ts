// ---------------------------------------------------------------------------
// Minimal in-memory IndexedDB mock for testing db.ts write gating & isolation
// ---------------------------------------------------------------------------
interface FakeRange {
  kind: "only" | "bound";
  value?: string;
  lower?: string;
  upper?: string;
}

export class FakeIDBKeyRange {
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

export function createMemoryIndexedDB() {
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
                          value: structuredClone(st.rows.get(key)),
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
