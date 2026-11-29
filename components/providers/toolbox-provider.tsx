"use client";

import * as React from "react";
import { githubRepo } from "@/lib/github-repo";
import { catalogUrlKey } from "@/lib/library-view";
import { syncPendingImportsQueue } from "@/lib/api/bulk-import";
import {
  ApiError,
  createTool,
  toolSaveError,
  fetchSession,
  fetchTools,
  isAccountMismatchError,
  isUnauthorizedError,
  setAccountMismatchHandler,
  setUnauthorizedHandler,
  signOutAccount,
  updateTool,
} from "@/lib/api/client";
import {
  HOME_STATE_STORAGE_KEY,
  LAST_USER_STORAGE_KEY,
  accountGuard,
  clearPrivateCaches,
  createAccountBroadcaster,
  isAccountScopeError,
  notifyServiceWorkerAccountActive,
  syncToolShell,
  type AccountBroadcastEvent,
  type AccountBroadcaster,
} from "@/lib/offline/account-guard";
import {
  clearUserOfflineData,
  countUnsyncedLocalWork,
  deletePendingImport,
  forgetTool,
  listPendingImports,
  putPendingImport,
  readCatalogTools,
  readSyncMeta,
  replaceCatalogTools,
  retryRemovedToolCleanup,
  REMOVED_KEY_PREFIX,
  upsertCatalogTool,
  writeSyncMeta,
} from "@/lib/offline/db";
import type { PendingSyncSettlement } from "@/lib/paste-import";
import type {
  PendingImportItem,
  SessionUser,
  SyncMeta,
  ToolSummary,
} from "@/lib/types";
import { isLibraryLimitError } from "@/lib/share-ui";
import { canonicalizeUrl } from "@/lib/url-parser";

interface HomeViewState {
  query: string;
  scrollY: number;
}

export interface AddToolOutcome {
  ok: boolean;
  offlineQueued?: boolean;
  aborted?: boolean;
  accountMismatch?: boolean;
  created?: boolean;
  alreadySaved?: boolean;
  pendingCreatedAt?: string;
  tool?: ToolSummary;
  error?: string;
  status?: number;
  limitReached?: boolean;
}

export interface RemoveSavedToolOutcome {
  ok: boolean;
  notFound?: boolean;
  accountMismatch?: boolean;
  networkError?: boolean;
  error?: string;
}

interface ToolboxContextValue {
  user: SessionUser | null;
  saveLimit: number | null;
  accountEpoch: number;
  authLoading: boolean;
  isOnline: boolean;
  tools: ToolSummary[];
  toolsLoading: boolean;
  syncMeta: SyncMeta | null;
  pendingImports: PendingImportItem[];
  syncingPending: boolean;
  homeQuery: string;
  setHomeQuery: (q: string) => void;
  saveHomeScrollY: (y: number) => void;
  consumeHomeScrollY: () => number;
  refreshCatalog: () => Promise<void>;
  reconcileSession: (opts?: { refreshOnSameUser?: boolean }) => Promise<void>;
  addToolByUrl: (
    rawUrl: string,
    opts?: { accountId?: string; epoch?: number; signal?: AbortSignal }
  ) => Promise<AddToolOutcome>;
  retryPendingImport: (item: PendingImportItem) => Promise<void>;
  removePendingImport: (
    canonicalUrl: string,
    opts?: { userId?: string; epoch?: number; expectedCreatedAt?: string }
  ) => Promise<boolean>;
  resolvePendingSyncForUndo: (
    userId: string,
    canonicalUrl: string,
    expectedQueuedAt: string
  ) => Promise<PendingSyncSettlement>;
  removeSavedTool: (
    userId: string,
    toolId: string,
    epoch: number,
    signal?: AbortSignal
  ) => Promise<RemoveSavedToolOutcome>;
  forgetMissingTool: (userId: string, toolId: string, epoch: number) => Promise<void>;
  syncAllPendingImports: () => Promise<void>;
  upsertLocalTool: (tool: ToolSummary) => void;
  checkUnsyncedBeforeSignOut: () => Promise<{
    pendingImports: number;
    noteDrafts: number;
  }>;
  performSignOut: () => Promise<void>;
}

const ToolboxContext = React.createContext<ToolboxContextValue | null>(null);

function readStoredUser(): SessionUser | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LAST_USER_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SessionUser;
    return parsed && typeof parsed.id === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function writeStoredUser(user: SessionUser | null) {
  if (typeof window === "undefined") return;
  try {
    if (user) {
      window.localStorage.setItem(LAST_USER_STORAGE_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(LAST_USER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage quota errors
  }
}

function readHomeState(): HomeViewState {
  if (typeof window === "undefined") return { query: "", scrollY: 0 };
  try {
    const raw = window.sessionStorage.getItem(HOME_STATE_STORAGE_KEY);
    if (!raw) return { query: "", scrollY: 0 };
    const parsed = JSON.parse(raw) as Partial<HomeViewState>;
    return {
      query: typeof parsed.query === "string" ? parsed.query : "",
      scrollY: typeof parsed.scrollY === "number" ? parsed.scrollY : 0,
    };
  } catch {
    return { query: "", scrollY: 0 };
  }
}

function writeHomeState(state: HomeViewState) {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(HOME_STATE_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage errors
  }
}

function clearHomeStateStorage() {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(HOME_STATE_STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

function sortByCollectedDesc(items: ToolSummary[]): ToolSummary[] {
  return [...items].sort(
    (a, b) => Date.parse(b.collectedAt || "") - Date.parse(a.collectedAt || "")
  );
}

function upsertInMemoryCatalog(
  existing: ToolSummary[],
  tool: ToolSummary
): ToolSummary[] {
  const filtered = existing.filter(
    (item) => item.id !== tool.id && item.canonicalUrl !== tool.canonicalUrl
  );
  return sortByCollectedDesc([tool, ...filtered]);
}

function upsertInMemoryPending(
  existing: PendingImportItem[],
  item: PendingImportItem
): PendingImportItem[] {
  const filtered = existing.filter(
    (p) => p.canonicalUrl !== item.canonicalUrl && p.key !== item.key
  );
  return [item, ...filtered].sort(
    (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  );
}

function isAbortLikeError(err: unknown): boolean {
  if (isAccountScopeError(err)) return true;
  if (err && typeof err === "object" && (err as { name?: unknown }).name === "AbortError") {
    return true;
  }
  return false;
}

export function ToolboxProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<SessionUser | null>(null);
  const [saveLimit, setSaveLimit] = React.useState<number | null>(null);
  const [accountEpoch, setAccountEpoch] = React.useState<number>(0);
  const [authLoading, setAuthLoading] = React.useState(true);
  const [isOnline, setIsOnline] = React.useState(true);
  const [tools, setTools] = React.useState<ToolSummary[]>([]);
  const [toolsLoading, setToolsLoading] = React.useState(true);
  const [syncMeta, setSyncMeta] = React.useState<SyncMeta | null>(null);
  const [pendingImports, setPendingImports] = React.useState<PendingImportItem[]>([]);
  const [syncingPending, setSyncingPending] = React.useState(false);

  const [homeQuery, setHomeQueryState] = React.useState("");
  const homeScrollRef = React.useRef<number>(0);
  const homeQueryRef = React.useRef<string>("");
  const activeUserIdRef = React.useRef<string | null>(null);
  const catalogRevision = React.useRef(0);
  const catalogToolsRef = React.useRef<ToolSummary[]>([]);
  const pendingImportsRef = React.useRef<PendingImportItem[]>([]);
  const syncingPendingRef = React.useRef<boolean>(false);
  const pendingSyncInFlightRef = React.useRef<Map<string, Promise<void>>>(new Map());
  const syncedPendingOutcomesRef = React.useRef<
    Map<
      string,
      { toolId: string; created: boolean; savedAt: string; pendingCreatedAt: string }
    >
  >(new Map());
  const cancelledPendingKeysRef = React.useRef<Set<string>>(new Set());
  const reconcilePromiseRef = React.useRef<Promise<void> | null>(null);
  const broadcasterRef = React.useRef<AccountBroadcaster | null>(null);
  const wasOfflineRef = React.useRef<boolean>(false);
  const lastFocusCheckRef = React.useRef<number>(0);

  const clearPendingSyncTracking = React.useCallback(() => {
    pendingSyncInFlightRef.current.clear();
    syncedPendingOutcomesRef.current.clear();
    cancelledPendingKeysRef.current.clear();
  }, []);

  // Restore saved home query & scroll position on mount
  React.useEffect(() => {
    const restored = readHomeState();
    setHomeQueryState(restored.query);
    homeQueryRef.current = restored.query;
    homeScrollRef.current = restored.scrollY;
  }, []);

  const resetHomeViewState = React.useCallback(() => {
    setHomeQueryState("");
    homeQueryRef.current = "";
    homeScrollRef.current = 0;
    clearHomeStateStorage();
  }, []);

  const setHomeQuery = React.useCallback((q: string) => {
    setHomeQueryState(q);
    homeQueryRef.current = q;
    writeHomeState({ query: q, scrollY: homeScrollRef.current });
  }, []);

  const saveHomeScrollY = React.useCallback((y: number) => {
    homeScrollRef.current = y;
    writeHomeState({ query: homeQueryRef.current, scrollY: y });
  }, []);

  const consumeHomeScrollY = React.useCallback(() => {
    return homeScrollRef.current;
  }, []);

  // Track connectivity and check for worker updates when the app resumes.
  React.useEffect(() => {
    const initialOnline = typeof navigator !== "undefined" ? navigator.onLine : true;
    setIsOnline(initialOnline);
    wasOfflineRef.current = !initialOnline;

    let registration: ServiceWorkerRegistration | undefined;
    let lastUpdateCheck = 0;
    const checkForWorkerUpdate = () => {
      if (!registration || !navigator.onLine || document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastUpdateCheck < 60_000) return;
      lastUpdateCheck = now;
      void registration.update().catch(() => undefined);
    };
    const handleOnline = () => {
      setIsOnline(true);
      checkForWorkerUpdate();
    };
    const handleOffline = () => {
      wasOfflineRef.current = true;
      setIsOnline(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    if ("serviceWorker" in navigator) {
      document.addEventListener("visibilitychange", checkForWorkerUpdate);
      void navigator.serviceWorker.register("/sw.js").then((registered) => {
        registration = registered;
      }).catch(() => undefined);
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      document.removeEventListener("visibilitychange", checkForWorkerUpdate);
    };
  }, []);

  const mergeWithPendingCards = React.useCallback(
    (catalogTools: ToolSummary[], pending: PendingImportItem[]): ToolSummary[] => {
      const existingCanonicals = new Set(catalogTools.map((t) => catalogUrlKey(t.canonicalUrl)));
      const pendingCards: ToolSummary[] = pending
        .filter((p) => !existingCanonicals.has(p.canonicalUrl))
        .map((p) => {
          const repoOnly = Boolean(githubRepo(p.canonicalUrl));
          return {
            id: `offline-${encodeURIComponent(p.canonicalUrl)}`,
            name: p.domain,
            domain: p.domain,
            canonicalUrl: p.canonicalUrl,
            displayUrl: p.rawUrl,
            aliases: [],
            tagline: null,
            summary: "离线暂存，恢复联网后自动提交并补全资料",
            useCases: [],
            features: [],
            screenshotUrl: null,
            screenshotCapturedAt: null,
            links: {
              website: repoOnly ? null : p.canonicalUrl,
              github: repoOnly ? p.canonicalUrl : null,
              x: null,
              repoOnly,
            },
            community: {
              status: "not_started",
              sampleCount: 0,
              positiveRate: null,
            },
            enrichmentStatus: "pending",
            collectedAt: p.createdAt,
            offlinePending: true,
          };
        });

      return sortByCollectedDesc([...pendingCards, ...catalogTools]);
    },
    []
  );

  const commitCatalogAndPending = React.useCallback(
    (
      userId: string,
      epoch: number,
      nextCatalog: ToolSummary[],
      nextPending: PendingImportItem[]
    ) => {
      if (!accountGuard.isCurrent(userId, epoch)) return false;
      catalogToolsRef.current = nextCatalog;
      pendingImportsRef.current = nextPending;
      setPendingImports(nextPending);
      setTools(mergeWithPendingCards(nextCatalog, nextPending));
      return true;
    },
    [mergeWithPendingCards]
  );

  const hydrateFromLocal = React.useCallback(
    async (userId: string, epoch: number) => {
      const revision = catalogRevision.current;
      await retryRemovedToolCleanup(userId, { epoch }).catch(() => undefined);
      if (!accountGuard.isCurrent(userId, epoch)) return;
      const [cachedTools, meta, pending] = await Promise.all([
        readCatalogTools(userId),
        readSyncMeta(userId),
        listPendingImports(userId),
      ]);
      if (!accountGuard.isCurrent(userId, epoch)) return;
      if (revision !== catalogRevision.current) return;
      commitCatalogAndPending(userId, epoch, cachedTools, pending);
      setSyncMeta(meta);
      setToolsLoading(false);
    },
    [commitCatalogAndPending]
  );

  const refreshCatalogForUser = React.useCallback(
    async (userId: string, expectedEpoch?: number) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const scope = accountGuard.isCurrent(userId, expectedEpoch)
        ? accountGuard.captureScope(userId, expectedEpoch)
        : null;
      if (!scope) return;

      const revision = ++catalogRevision.current;
      const isCurrent = () => revision === catalogRevision.current && accountGuard.isCurrent(scope.accountId, scope.epoch);
      const existingMeta = await readSyncMeta(userId);
      if (!isCurrent()) return;

      const syncingMeta: SyncMeta = {
        userId,
        status: "syncing",
        cachedCount: existingMeta?.cachedCount ?? 0,
        totalCount: existingMeta?.totalCount ?? null,
        lastSyncedAt: existingMeta?.lastSyncedAt ?? null,
        lastError: null,
      };
      setSyncMeta(syncingMeta);

      try {
        const freshTools = await fetchTools({
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: scope.signal,
        });
        if (!isCurrent()) return;

        const syncedAt = new Date().toISOString();
        const wrote = await replaceCatalogTools(userId, freshTools, syncedAt, {
          epoch: scope.epoch, isCurrent,
        });
        if (!wrote || !isCurrent()) return;

        const pending = await listPendingImports(userId);
        if (!isCurrent()) return;

        commitCatalogAndPending(userId, scope.epoch, freshTools, pending);
        setSyncMeta({
          userId,
          status: "complete",
          cachedCount: freshTools.length,
          totalCount: freshTools.length,
          lastSyncedAt: syncedAt,
          lastError: null,
        });
      } catch (err) {
        if (
          isAccountScopeError(err) ||
          isAbortLikeError(err) ||
          isAccountMismatchError(err) ||
          isUnauthorizedError(err) ||
          !isCurrent()
        ) {
          return;
        }
        // Preserve previous complete version if refresh fails; flag partial if initial sync never completed
        const message = err instanceof Error ? err.message : "同步失败";
        const fallbackMeta: SyncMeta = existingMeta?.lastSyncedAt
          ? {
              ...existingMeta,
              status: "complete",
              lastError: message,
            }
          : {
              userId,
              status: existingMeta && existingMeta.cachedCount > 0 ? "partial" : "error",
              cachedCount: existingMeta?.cachedCount ?? 0,
              totalCount: existingMeta?.totalCount ?? null,
              lastSyncedAt: null,
              lastError: message,
            };
        await writeSyncMeta(fallbackMeta, { epoch: scope.epoch });
        if (isCurrent()) {
          setSyncMeta(fallbackMeta);
        }
      } finally {
        if (isCurrent()) {
          setToolsLoading(false);
        }
      }
    },
    [commitCatalogAndPending]
  );

  /**
   * Transitions this tab to signed-out state:
   * 1. Invalidates in-flight work FIRST (epoch bump + AbortController abort + IDB write block)
   * 2. Clears all React state, refs, and sessionStorage
   * 3. Broadcasts sign-out to peer tabs (when initiated locally)
   * 4. Clears IndexedDB for the signed-out account & clears private thumbnail cache
   */
  const transitionToSignedOut = React.useCallback(
    async (
      previousUserId: string | null,
      opts: { broadcast: boolean; clearOfflineData: boolean }
    ) => {
      const nextState = accountGuard.invalidate(null, "sign-out");
      activeUserIdRef.current = null;
      catalogToolsRef.current = [];
      pendingImportsRef.current = [];
      syncingPendingRef.current = false;
      clearPendingSyncTracking();

      setAccountEpoch(nextState.epoch);
      setUser(null);
      setSaveLimit(null);
      setTools([]);
      setPendingImports([]);
      setSyncMeta(null);
      setSyncingPending(false);
      setToolsLoading(false);
      setAuthLoading(false);
      resetHomeViewState();
      writeStoredUser(null);

      if (opts.broadcast) {
        broadcasterRef.current?.publishSignOut(previousUserId);
      }

      await Promise.allSettled([
        opts.clearOfflineData && previousUserId
          ? clearUserOfflineData(previousUserId)
          : Promise.resolve(),
        clearPrivateCaches("signout"),
      ]);
    },
    [resetHomeViewState]
  );

  /**
   * Transitions this tab to a different authenticated account:
   * 1. Invalidates in-flight work for the previous account FIRST
   * 2. Clears old account's React state, refs, and sessionStorage
   * 3. Broadcasts account switch to peer tabs (when initiated locally)
   * 4. Clears private thumbnail cache & notifies SW of the new account
   * 5. Hydrates and refreshes the new account's library
   */
  const transitionToAccount = React.useCallback(
    async (
      nextUser: SessionUser,
      opts: {
        broadcast: boolean;
        clearOldThumbs: boolean;
        refreshOnline: boolean;
        saveLimit?: number | null;
      }
    ) => {
      const prevUserId = activeUserIdRef.current;
      const nextState = accountGuard.invalidate(nextUser.id, "account-switch");
      activeUserIdRef.current = nextUser.id;
      catalogToolsRef.current = [];
      pendingImportsRef.current = [];
      syncingPendingRef.current = false;
      clearPendingSyncTracking();

      setAccountEpoch(nextState.epoch);
      setUser(nextUser);
      setSaveLimit(opts.saveLimit ?? null);
      setTools([]);
      setPendingImports([]);
      setSyncMeta(null);
      setSyncingPending(false);
      setToolsLoading(true);
      setAuthLoading(false);
      if (prevUserId && prevUserId !== nextUser.id) {
        resetHomeViewState();
      }
      writeStoredUser(nextUser);

      if (opts.broadcast) {
        broadcasterRef.current?.publishAccountSwitch(nextUser.id, prevUserId);
      }

      if (opts.clearOldThumbs) {
        await clearPrivateCaches("account-switch");
      }
      await notifyServiceWorkerAccountActive(nextUser.id);

      if (!accountGuard.isCurrent(nextUser.id, nextState.epoch)) return;

      await hydrateFromLocal(nextUser.id, nextState.epoch);
      if (opts.refreshOnline && accountGuard.isCurrent(nextUser.id, nextState.epoch)) {
        await refreshCatalogForUser(nextUser.id, nextState.epoch);
      }
    },
    [hydrateFromLocal, refreshCatalogForUser, resetHomeViewState]
  );

  const reconcileSession = React.useCallback(
    async (opts?: { refreshOnSameUser?: boolean }) => {
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      if (reconcilePromiseRef.current) {
        return reconcilePromiseRef.current;
      }

      const task = (async () => {
        try {
          const session = await fetchSession();
          const currentUid = activeUserIdRef.current;
          const storedUid = readStoredUser()?.id ?? null;

          if (!session.user || !session.owner) {
            if (currentUid || storedUid) {
              await transitionToSignedOut(currentUid ?? storedUid, {
                broadcast: true,
                clearOfflineData: true,
              });
            } else {
              const nextState = accountGuard.invalidate(null, "no-session");
              setAccountEpoch(nextState.epoch);
              setUser(null);
              setAuthLoading(false);
              setToolsLoading(false);
            }
            return;
          }

          if (session.user.id !== currentUid) {
            await transitionToAccount(session.user, {
              broadcast: true,
              clearOldThumbs: Boolean(currentUid || (storedUid && storedUid !== session.user.id)),
              refreshOnline: true,
              saveLimit: session.saveLimit ?? null,
            });
            return;
          }

          writeStoredUser(session.user);
          setUser(session.user);
          setSaveLimit(session.saveLimit ?? null);
          if (opts?.refreshOnSameUser) {
            await refreshCatalogForUser(session.user.id, accountGuard.getEpoch());
          }
        } catch {
          // Transient network failure: stay on current cached state
        }
      })().finally(() => {
        reconcilePromiseRef.current = null;
      });

      reconcilePromiseRef.current = task;
      return task;
    },
    [refreshCatalogForUser, transitionToAccount, transitionToSignedOut]
  );

  // Wire global API mismatch / 401 listeners so any private request detecting an
  // account switch or expired session immediately invalidates in-flight work and reconciles.
  React.useEffect(() => {
    const handleMismatchOrUnauth = (requestAccountId: string) => {
      if (activeUserIdRef.current === requestAccountId) {
        // Immediately invalidate in-flight work for the mismatched account before reconciling
        const nextState = accountGuard.invalidate(null, "account-mismatch-reconcile");
        activeUserIdRef.current = null;
        catalogToolsRef.current = [];
        pendingImportsRef.current = [];
        syncingPendingRef.current = false;
        clearPendingSyncTracking();
        setAccountEpoch(nextState.epoch);
        setTools([]);
        setPendingImports([]);
        setSyncMeta(null);
        setSyncingPending(false);
        setToolsLoading(true);
      }
      void reconcileSession();
    };

    setAccountMismatchHandler((accountId) => handleMismatchOrUnauth(accountId));
    setUnauthorizedHandler((accountId) => handleMismatchOrUnauth(accountId));

    return () => {
      setAccountMismatchHandler(null);
      setUnauthorizedHandler(null);
    };
  }, [reconcileSession]);

  // Cross-tab BroadcastChannel + storage fallback listener
  React.useEffect(() => {
    const onCrossTabEvent = (evt: AccountBroadcastEvent) => {
      if (evt.type === "SIGN_OUT") {
        const prevUid = activeUserIdRef.current ?? evt.previousAccountId;
        void transitionToSignedOut(prevUid, {
          broadcast: false,
          clearOfflineData: true,
        });
        return;
      }

      if (evt.type === "ACCOUNT_SWITCH") {
        if (evt.accountId === activeUserIdRef.current) return;

        // Immediately invalidate old account's in-flight work & clear UI before reconciling
        const nextState = accountGuard.invalidate(null, "cross-tab-account-switch");
        activeUserIdRef.current = null;
        catalogToolsRef.current = [];
        pendingImportsRef.current = [];
        syncingPendingRef.current = false;
        clearPendingSyncTracking();
        setAccountEpoch(nextState.epoch);
        setUser(null);
        setTools([]);
        setPendingImports([]);
        setSyncMeta(null);
        setSyncingPending(false);
        setToolsLoading(true);
        resetHomeViewState();

        void (async () => {
          await clearPrivateCaches("account-switch");
          const onlineNow = typeof navigator !== "undefined" ? navigator.onLine : true;
          if (onlineNow) {
            await reconcileSession();
          } else {
            const stored = readStoredUser();
            if (stored && stored.id === evt.accountId) {
              await transitionToAccount(stored, {
                broadcast: false,
                clearOldThumbs: false,
                refreshOnline: false,
              });
            } else {
              setToolsLoading(false);
              setAuthLoading(false);
            }
          }
        })();
      }
    };

    const broadcaster = createAccountBroadcaster(onCrossTabEvent);
    broadcasterRef.current = broadcaster;

    return () => {
      broadcaster.close();
      broadcasterRef.current = null;
    };
  }, [reconcileSession, resetHomeViewState, transitionToAccount, transitionToSignedOut]);

  // Initial session check (supports offline reopening for the last signed-in user)
  React.useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const onlineNow = typeof navigator !== "undefined" ? navigator.onLine : true;
      const storedUser = readStoredUser();

      if (!onlineNow) {
        if (!cancelled) {
          if (storedUser) {
            const scope = accountGuard.activate(storedUser.id);
            activeUserIdRef.current = storedUser.id;
            setAccountEpoch(scope.epoch);
            setUser(storedUser);
            setAuthLoading(false);
            void notifyServiceWorkerAccountActive(storedUser.id);
            await hydrateFromLocal(storedUser.id, scope.epoch);
          } else {
            const state = accountGuard.invalidate(null, "offline-unauthenticated");
            activeUserIdRef.current = null;
            setAccountEpoch(state.epoch);
            setUser(null);
            setAuthLoading(false);
            setToolsLoading(false);
          }
        }
        return;
      }

      try {
        const session = await fetchSession();
        if (cancelled) return;

        if (session.user && session.owner) {
          const switchedFromDifferentStored =
            Boolean(storedUser && storedUser.id !== session.user.id);
          await transitionToAccount(session.user, {
            broadcast: switchedFromDifferentStored,
            clearOldThumbs: switchedFromDifferentStored,
            refreshOnline: true,
            saveLimit: session.saveLimit ?? null,
          });
        } else {
          await transitionToSignedOut(storedUser?.id ?? null, {
            broadcast: Boolean(storedUser),
            clearOfflineData: Boolean(storedUser),
          });
        }
      } catch (err) {
        if (cancelled) return;
        // Network error while offline/flaky: fall back to cached user if available
        if (!(err instanceof ApiError)) {
          if (storedUser) {
            const scope = accountGuard.activate(storedUser.id);
            activeUserIdRef.current = storedUser.id;
            setAccountEpoch(scope.epoch);
            setUser(storedUser);
            setAuthLoading(false);
            await hydrateFromLocal(storedUser.id, scope.epoch);
            return;
          }
        }
        const state = accountGuard.invalidate(null, "bootstrap-auth-failed");
        activeUserIdRef.current = null;
        setAccountEpoch(state.epoch);
        setUser(null);
        setAuthLoading(false);
        setToolsLoading(false);
      }
    }

    void bootstrap();

    return () => {
      cancelled = true;
    };
  }, [hydrateFromLocal, transitionToAccount, transitionToSignedOut]);

  // Re-verify session and refresh catalog when connectivity returns
  React.useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true;
      return;
    }
    if (!wasOfflineRef.current) return;
    wasOfflineRef.current = false;
    void reconcileSession({ refreshOnSameUser: true });
  }, [isOnline, reconcileSession]);

  // Re-verify session on tab focus / visibility restore (detects OAuth sign-out/switch in other tabs)
  React.useEffect(() => {
    const checkOnReturn = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") {
        return;
      }
      if (typeof navigator !== "undefined" && !navigator.onLine) return;
      const now = Date.now();
      if (now - lastFocusCheckRef.current < 1500) return;
      lastFocusCheckRef.current = now;
      void reconcileSession({ refreshOnSameUser: true });
    };

    window.addEventListener("focus", checkOnReturn);
    document.addEventListener("visibilitychange", checkOnReturn);
    return () => {
      window.removeEventListener("focus", checkOnReturn);
      document.removeEventListener("visibilitychange", checkOnReturn);
    };
  }, [reconcileSession]);

  const refreshCatalog = React.useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return;
    await refreshCatalogForUser(uid, accountGuard.getEpoch());
  }, [refreshCatalogForUser]);

  const upsertLocalTool = React.useCallback(
    (tool: ToolSummary) => {
      const uid = activeUserIdRef.current;
      if (!uid) return;
      const epoch = accountGuard.getEpoch();
      if (!accountGuard.isCurrent(uid, epoch)) return;

      const nextCatalog = upsertInMemoryCatalog(catalogToolsRef.current, tool);
      commitCatalogAndPending(uid, epoch, nextCatalog, pendingImportsRef.current);
      upsertCatalogTool(uid, tool, { epoch }).catch(() => undefined);
    },
    [commitCatalogAndPending]
  );

  const addToolByUrl = React.useCallback(
    async (
      rawUrl: string,
      opts?: { accountId?: string; epoch?: number; signal?: AbortSignal }
    ): Promise<AddToolOutcome> => {
      const uid = opts?.accountId ?? activeUserIdRef.current;
      if (!uid) return { ok: false, error: "请先登录" };

      if (opts?.signal?.aborted) {
        return { ok: false, aborted: true };
      }

      let scope;
      try {
        scope = accountGuard.captureScope(uid, opts?.epoch);
      } catch {
        return { ok: false, aborted: true, accountMismatch: true };
      }

      const parsed = canonicalizeUrl(rawUrl);
      if (!parsed.valid || !parsed.canonicalUrl || !parsed.domain) {
        return { ok: false, error: parsed.reason ?? "网址无效" };
      }

      const onlineNow = typeof navigator !== "undefined" ? navigator.onLine : isOnline;

      const enqueueLocally = async (errorNote: string | null): Promise<AddToolOutcome> => {
        if (opts?.signal?.aborted || !accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          return { ok: false, aborted: true, accountMismatch: true };
        }
        if (
          catalogToolsRef.current.some(
            (t) => !t.offlinePending && catalogUrlKey(t.canonicalUrl) === parsed.canonicalUrl
          )
        ) {
          return {
            ok: true,
            offlineQueued: true,
            created: false,
            alreadySaved: true,
          };
        }
        if (
          pendingImportsRef.current.some(
            (p) => p.userId === scope.accountId && p.canonicalUrl === parsed.canonicalUrl
          )
        ) {
          return { ok: true, offlineQueued: true, created: false };
        }

        const pendingKey = `${scope.accountId}::${parsed.canonicalUrl}`;
        cancelledPendingKeysRef.current.delete(pendingKey);
        syncedPendingOutcomesRef.current.delete(pendingKey);

        const createdAt = new Date().toISOString();
        const pendingItem: PendingImportItem = {
          key: pendingKey,
          userId: scope.accountId,
          rawUrl: parsed.canonicalUrl!,
          canonicalUrl: parsed.canonicalUrl!,
          domain: parsed.domain!,
          status: "pending",
          error: errorNote,
          createdAt,
        };
        const wrote = await putPendingImport(pendingItem, { epoch: scope.epoch });
        if (!wrote || !accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          return { ok: false, aborted: true, accountMismatch: true };
        }
        const updatedPending = upsertInMemoryPending(pendingImportsRef.current, pendingItem);
        commitCatalogAndPending(
          scope.accountId,
          scope.epoch,
          catalogToolsRef.current,
          updatedPending
        );
        return { ok: true, offlineQueued: true, created: true, pendingCreatedAt: createdAt };
      };

      if (!onlineNow) {
        return enqueueLocally(null);
      }

      try {
        const { tool, created } = await createTool(parsed.canonicalUrl, {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: opts?.signal ?? scope.signal,
        });
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          return { ok: false, aborted: true, accountMismatch: true };
        }

        await upsertCatalogTool(scope.accountId, tool, { epoch: scope.epoch });
        await deletePendingImport(scope.accountId, parsed.canonicalUrl, {
          epoch: scope.epoch,
        });
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          return { ok: false, aborted: true, accountMismatch: true };
        }

        const nextCatalog = upsertInMemoryCatalog(catalogToolsRef.current, tool);
        const nextPending = pendingImportsRef.current.filter(
          (p) => p.canonicalUrl !== parsed.canonicalUrl
        );
        commitCatalogAndPending(scope.accountId, scope.epoch, nextCatalog, nextPending);
        return { ok: true, tool, created };
      } catch (err) {
        if (
          isAccountMismatchError(err) ||
          isUnauthorizedError(err) ||
          !accountGuard.isCurrent(scope.accountId, scope.epoch)
        ) {
          return { ok: false, aborted: true, accountMismatch: true };
        }
        if (isAbortLikeError(err) || opts?.signal?.aborted) {
          return { ok: false, aborted: true };
        }
        // Genuine network failure during submit while still on same account -> fall back to offline pending queue
        if (!(err instanceof ApiError)) {
          return enqueueLocally("网络中断，已暂存本机");
        }
        return {
          ok: false,
          error: toolSaveError(err),
          status: err.status,
          limitReached: isLibraryLimitError(err.status, err.message),
        };
      }
    },
    [commitCatalogAndPending, isOnline]
  );

  const retryPendingImport = React.useCallback(
    async (item: PendingImportItem) => {
      const uid = activeUserIdRef.current;
      if (!uid || !isOnline || item.userId !== uid) return;

      let scope;
      try {
        scope = accountGuard.captureScope(uid);
      } catch {
        return;
      }

      const key = `${scope.accountId}::${item.canonicalUrl}`;
      const currentPending = pendingImportsRef.current.find(
        (p) => p.canonicalUrl === item.canonicalUrl && p.createdAt === item.createdAt
      );
      if (cancelledPendingKeysRef.current.has(key) || !currentPending) {
        return;
      }

      // Verify same account once before pushing offline item
      const session = await fetchSession({ signal: scope.signal }).catch(() => null);
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
      if (!session?.user || session.owner !== scope.accountId) {
        void reconcileSession();
        return;
      }

      if (
        cancelledPendingKeysRef.current.has(key) ||
        !pendingImportsRef.current.some(
          (p) => p.canonicalUrl === item.canonicalUrl && p.createdAt === item.createdAt
        )
      ) {
        return;
      }

      let resolveSync!: () => void;
      const syncPromise = new Promise<void>((resolve) => {
        resolveSync = resolve;
      });
      pendingSyncInFlightRef.current.set(key, syncPromise);

      try {
        const syncingItem: PendingImportItem = { ...item, status: "syncing", error: null };
        const wroteSyncing = await putPendingImport(syncingItem, { epoch: scope.epoch });
        if (!wroteSyncing || !accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

        const syncingList = upsertInMemoryPending(pendingImportsRef.current, syncingItem);
        commitCatalogAndPending(scope.accountId, scope.epoch, catalogToolsRef.current, syncingList);

        const { tool, created } = await createTool(item.canonicalUrl, {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: scope.signal,
        });
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

        syncedPendingOutcomesRef.current.set(key, {
          toolId: tool.id,
          created,
          savedAt: tool.collectedAt,
          pendingCreatedAt: item.createdAt,
        });

        await upsertCatalogTool(scope.accountId, tool, { epoch: scope.epoch });
        await deletePendingImport(scope.accountId, item.canonicalUrl, {
          epoch: scope.epoch,
        });
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

        const nextCatalog = upsertInMemoryCatalog(catalogToolsRef.current, tool);
        const remaining = pendingImportsRef.current.filter(
          (p) => p.canonicalUrl !== item.canonicalUrl
        );
        commitCatalogAndPending(scope.accountId, scope.epoch, nextCatalog, remaining);
      } catch (err) {
        if (
          isAbortLikeError(err) ||
          isAccountMismatchError(err) ||
          isUnauthorizedError(err) ||
          !accountGuard.isCurrent(scope.accountId, scope.epoch)
        ) {
          return;
        }
        const failedItem: PendingImportItem = {
          ...item,
          status: "failed",
          error: toolSaveError(err),
        };
        await putPendingImport(failedItem, { epoch: scope.epoch });
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

        const nextPending = upsertInMemoryPending(pendingImportsRef.current, failedItem);
        commitCatalogAndPending(scope.accountId, scope.epoch, catalogToolsRef.current, nextPending);
      } finally {
        if (pendingSyncInFlightRef.current.get(key) === syncPromise) {
          pendingSyncInFlightRef.current.delete(key);
        }
        resolveSync();
      }
    },
    [commitCatalogAndPending, isOnline, reconcileSession]
  );

  const removePendingImport = React.useCallback(
    async (
      canonicalUrl: string,
      opts?: { userId?: string; epoch?: number; expectedCreatedAt?: string }
    ): Promise<boolean> => {
      const uid = opts?.userId ?? activeUserIdRef.current;
      if (!uid) return false;
      const epoch = opts?.epoch ?? accountGuard.getEpoch();
      if (!accountGuard.isCurrent(uid, epoch)) return false;

      if (opts?.expectedCreatedAt) {
        const matchInMem = pendingImportsRef.current.find(
          (p) => p.userId === uid && p.canonicalUrl === canonicalUrl
        );
        if (matchInMem && matchInMem.createdAt !== opts.expectedCreatedAt) {
          // A newer pending item replaced this URL; never remove it from a stale undo.
          return false;
        }
      }

      const key = `${uid}::${canonicalUrl}`;
      cancelledPendingKeysRef.current.add(key);

      const deleted = await deletePendingImport(uid, canonicalUrl, { epoch });
      if (!accountGuard.isCurrent(uid, epoch)) return false;

      const remaining = pendingImportsRef.current.filter(
        (p) => p.canonicalUrl !== canonicalUrl
      );
      commitCatalogAndPending(uid, epoch, catalogToolsRef.current, remaining);
      return deleted;
    },
    [commitCatalogAndPending]
  );

  const resolvePendingSyncForUndo = React.useCallback(
    async (
      userId: string,
      canonicalUrl: string,
      expectedQueuedAt: string
    ): Promise<PendingSyncSettlement> => {
      const key = `${userId}::${canonicalUrl}`;

      const currentInMem = pendingImportsRef.current.find(
        (p) => p.userId === userId && p.canonicalUrl === canonicalUrl
      );
      if (currentInMem && currentInMem.createdAt !== expectedQueuedAt) {
        // Replaced by a later pending queue entry -> never cancel or delete it
        return { state: "readded" };
      }

      // Mark cancelled before waiting so unstarted queued syncs skip this specific entry
      cancelledPendingKeysRef.current.add(key);

      const inFlight = pendingSyncInFlightRef.current.get(key);
      if (inFlight) {
        await inFlight.catch(() => undefined);
      }

      const synced = syncedPendingOutcomesRef.current.get(key);
      if (synced) {
        if (synced.pendingCreatedAt !== expectedQueuedAt) {
          return { state: "readded" };
        }
        return {
          state: "synced",
          toolId: synced.toolId,
          created: synced.created,
          savedAt: synced.savedAt,
        };
      }

      const postInMem = pendingImportsRef.current.find(
        (p) => p.userId === userId && p.canonicalUrl === canonicalUrl
      );
      if (postInMem) {
        return postInMem.createdAt === expectedQueuedAt
          ? { state: "pending" }
          : { state: "readded" };
      }

      const idbPending = await listPendingImports(userId).catch(() => []);
      const postIdb = idbPending.find((p) => p.canonicalUrl === canonicalUrl);
      if (postIdb) {
        return postIdb.createdAt === expectedQueuedAt
          ? { state: "pending" }
          : { state: "readded" };
      }

      return { state: "absent" };
    },
    []
  );

  /**
   * Forgets a tool the server no longer lists for this account. IndexedDB
   * failures are recorded by forgetTool and retried on the next load, so the
   * in-memory catalog can drop the tool immediately either way.
   */
  const hideRemovedTools = React.useCallback(
    (accountId: string, epoch: number, ids: Set<string>) => {
      if (!accountGuard.isCurrent(accountId, epoch)) return;
      ++catalogRevision.current;
      const nextCatalog = catalogToolsRef.current.filter(tool => !ids.has(tool.id));
      commitCatalogAndPending(accountId, epoch, nextCatalog, pendingImportsRef.current);
      setToolsLoading(false);
    }, [commitCatalogAndPending]
  );

  React.useEffect(() => {
    const onRemoval = (event: StorageEvent) => {
      const accountId = activeUserIdRef.current;
      if (!accountId || event.key !== REMOVED_KEY_PREFIX + accountId || !event.newValue) return;
      let ids: unknown;
      try { ids = JSON.parse(event.newValue); } catch { return; }
      if (!Array.isArray(ids) || !ids.every(id => typeof id === "string")) return;
      const epoch = accountGuard.getEpoch();
      hideRemovedTools(accountId, epoch, new Set(ids));
      void refreshCatalogForUser(accountId, epoch);
    };
    window.addEventListener("storage", onRemoval);
    return () => window.removeEventListener("storage", onRemoval);
  }, [hideRemovedTools, refreshCatalogForUser]);

  const dropToolLocally = React.useCallback(
    async (accountId: string, epoch: number, toolId: string) => {
      hideRemovedTools(accountId, epoch, new Set([toolId]));
      const cleanup = forgetTool(accountId, toolId, { epoch }).catch(() => undefined);
      void syncToolShell(toolId, "forget");
      for (const [k, v] of syncedPendingOutcomesRef.current.entries()) {
        if (v.toolId === toolId) syncedPendingOutcomesRef.current.delete(k);
      }
      await cleanup;
      if (accountGuard.isCurrent(accountId, epoch)) void refreshCatalogForUser(accountId, epoch);
    },
    [hideRemovedTools, refreshCatalogForUser]
  );

  const forgetMissingTool = React.useCallback(
    async (userId: string, toolId: string, epoch: number) => {
      if (!accountGuard.isCurrent(userId, epoch)) return;
      await dropToolLocally(userId, epoch, toolId);
    },
    [dropToolLocally]
  );

  const removeSavedTool = React.useCallback(
    async (
      userId: string,
      toolId: string,
      epoch: number,
      signal?: AbortSignal
    ): Promise<RemoveSavedToolOutcome> => {
      if (signal?.aborted || !accountGuard.isCurrent(userId, epoch)) {
        return { ok: false, accountMismatch: true };
      }

      let scope;
      try {
        scope = accountGuard.captureScope(userId, epoch);
      } catch {
        return { ok: false, accountMismatch: true };
      }

      const cleanLocal = () => dropToolLocally(scope.accountId, scope.epoch, toolId);

      try {
        await updateTool(toolId, "DELETE", {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: signal ?? scope.signal,
        });
        await cleanLocal();
        return { ok: true };
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) {
          await cleanLocal();
          return { ok: true, notFound: true };
        }
        if (
          isAccountScopeError(err) ||
          isAbortLikeError(err) ||
          isAccountMismatchError(err) ||
          isUnauthorizedError(err) ||
          signal?.aborted ||
          !accountGuard.isCurrent(scope.accountId, scope.epoch)
        ) {
          return { ok: false, accountMismatch: true };
        }
        if (!(err instanceof ApiError)) {
          return {
            ok: false,
            networkError: true,
            error: "网络中断，请联网后重试",
          };
        }
        return { ok: false, error: err.message };
      }
    },
    [dropToolLocally]
  );

  const syncAllPendingImports = React.useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid || !isOnline || syncingPendingRef.current) return;

    let scope;
    try {
      scope = accountGuard.captureScope(uid);
    } catch {
      return;
    }

    syncingPendingRef.current = true;
    setSyncingPending(true);

    try {
      await syncPendingImportsQueue<
        PendingImportItem,
        { tool: ToolSummary; created: boolean; skipped?: false } | { skipped: true }
      >({
        accountId: scope.accountId,
        isCurrent: () => accountGuard.isCurrent(scope.accountId, scope.epoch),
        verifySessionOnce: async () => {
          const session = await fetchSession({ signal: scope.signal });
          if (!session?.user || session.owner !== scope.accountId) {
            void reconcileSession();
            return false;
          }
          return true;
        },
        loadItems: () => listPendingImports(scope.accountId),
        isAuthOrScopeError: (err) =>
          isAbortLikeError(err) ||
          isAccountMismatchError(err) ||
          isUnauthorizedError(err),
        onItemSyncing: async (item) => {
          const key = `${scope.accountId}::${item.canonicalUrl}`;
          if (
            cancelledPendingKeysRef.current.has(key) ||
            !pendingImportsRef.current.some(
              (p) => p.canonicalUrl === item.canonicalUrl && p.createdAt === item.createdAt
            )
          ) {
            return;
          }
          const syncingItem: PendingImportItem = { ...item, status: "syncing", error: null };
          await putPendingImport(syncingItem, { epoch: scope.epoch });
          if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
          const nextPending = upsertInMemoryPending(pendingImportsRef.current, syncingItem);
          commitCatalogAndPending(
            scope.accountId,
            scope.epoch,
            catalogToolsRef.current,
            nextPending
          );
        },
        submitItem: async (item) => {
          const key = `${scope.accountId}::${item.canonicalUrl}`;
          if (
            cancelledPendingKeysRef.current.has(key) ||
            !pendingImportsRef.current.some(
              (p) => p.canonicalUrl === item.canonicalUrl && p.createdAt === item.createdAt
            )
          ) {
            return { skipped: true as const };
          }
          let resolveSync!: () => void;
          const syncPromise = new Promise<void>((resolve) => {
            resolveSync = resolve;
          });
          pendingSyncInFlightRef.current.set(key, syncPromise);
          try {
            const res = await createTool(item.canonicalUrl, {
              accountId: scope.accountId,
              epoch: scope.epoch,
              signal: scope.signal,
            });
            if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
              syncedPendingOutcomesRef.current.set(key, {
                toolId: res.tool.id,
                created: res.created,
                savedAt: res.tool.collectedAt,
                pendingCreatedAt: item.createdAt,
              });
            }
            return res;
          } finally {
            if (pendingSyncInFlightRef.current.get(key) === syncPromise) {
              pendingSyncInFlightRef.current.delete(key);
            }
            resolveSync();
          }
        },
        onItemSucceeded: async (item, res) => {
          if ("skipped" in res && res.skipped) return;
          if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
          const { tool } = res;
          await upsertCatalogTool(scope.accountId, tool, { epoch: scope.epoch });
          await deletePendingImport(scope.accountId, item.canonicalUrl, {
            epoch: scope.epoch,
          });
          if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
          const nextCatalog = upsertInMemoryCatalog(catalogToolsRef.current, tool);
          const remaining = pendingImportsRef.current.filter(
            (p) => p.canonicalUrl !== item.canonicalUrl
          );
          commitCatalogAndPending(scope.accountId, scope.epoch, nextCatalog, remaining);
        },
        onItemFailed: async (item, err) => {
          const key = `${scope.accountId}::${item.canonicalUrl}`;
          if (
            cancelledPendingKeysRef.current.has(key) ||
            !accountGuard.isCurrent(scope.accountId, scope.epoch)
          ) {
            return;
          }
          const failedItem: PendingImportItem = {
            ...item,
            status: "failed",
            error: toolSaveError(err),
          };
          await putPendingImport(failedItem, { epoch: scope.epoch });
          if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
          const nextPending = upsertInMemoryPending(pendingImportsRef.current, failedItem);
          commitCatalogAndPending(
            scope.accountId,
            scope.epoch,
            catalogToolsRef.current,
            nextPending
          );
        },
      });
    } finally {
      syncingPendingRef.current = false;
      setSyncingPending(false);
    }
  }, [commitCatalogAndPending, isOnline, reconcileSession]);

  const checkUnsyncedBeforeSignOut = React.useCallback(async () => {
    const uid = activeUserIdRef.current;
    if (!uid) return { pendingImports: 0, noteDrafts: 0 };
    return countUnsyncedLocalWork(uid);
  }, []);

  const performSignOut = React.useCallback(async () => {
    const uid = activeUserIdRef.current;
    // Invalidate in-flight work BEFORE clearing storage, broadcast to peer tabs,
    // and purge private IndexedDB + thumbnail caches.
    await transitionToSignedOut(uid, {
      broadcast: true,
      clearOfflineData: true,
    });
    await signOutAccount();
  }, [transitionToSignedOut]);

  const value = React.useMemo<ToolboxContextValue>(
    () => ({
      user,
      saveLimit,
      accountEpoch,
      authLoading,
      isOnline,
      tools,
      toolsLoading,
      syncMeta,
      pendingImports,
      syncingPending,
      homeQuery,
      setHomeQuery,
      saveHomeScrollY,
      consumeHomeScrollY,
      refreshCatalog,
      reconcileSession,
      addToolByUrl,
      retryPendingImport,
      removePendingImport,
      resolvePendingSyncForUndo,
      removeSavedTool,
      forgetMissingTool,
      syncAllPendingImports,
      upsertLocalTool,
      checkUnsyncedBeforeSignOut,
      performSignOut,
    }),
    [
      user,
      saveLimit,
      accountEpoch,
      authLoading,
      isOnline,
      tools,
      toolsLoading,
      syncMeta,
      pendingImports,
      syncingPending,
      homeQuery,
      setHomeQuery,
      saveHomeScrollY,
      consumeHomeScrollY,
      refreshCatalog,
      reconcileSession,
      addToolByUrl,
      retryPendingImport,
      removePendingImport,
      resolvePendingSyncForUndo,
      removeSavedTool,
      forgetMissingTool,
      syncAllPendingImports,
      upsertLocalTool,
      checkUnsyncedBeforeSignOut,
      performSignOut,
    ]
  );

  return (
    <ToolboxContext.Provider value={value}>{children}</ToolboxContext.Provider>
  );
}

export function useToolbox() {
  const ctx = React.useContext(ToolboxContext);
  if (!ctx) {
    throw new Error("useToolbox must be used within ToolboxProvider");
  }
  return ctx;
}
