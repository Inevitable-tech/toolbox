export const DEFAULT_BULK_CONCURRENCY = 4;
export const MAX_BULK_CONCURRENCY = 8;

export interface BoundedItemResult<T, R> {
  item: T;
  index: number;
  status: "fulfilled" | "rejected" | "aborted";
  value?: R;
  error?: unknown;
}

export interface BoundedRunOutcome<T, R> {
  results: Array<BoundedItemResult<T, R>>;
  stoppedEarly: boolean;
  completedCount: number;
  failedCount: number;
  abortedCount: number;
}

export interface BoundedRunOptions<T, R> {
  concurrency?: number;
  shouldContinue?: () => boolean;
  shouldStopAllOnError?: (err: unknown, item: T) => boolean;
  shouldStopAllOnResult?: (value: R, item: T) => boolean;
  onItemStart?: (item: T, index: number) => void;
  onItemFulfilled?: (item: T, value: R, index: number) => void;
  onItemRejected?: (item: T, error: unknown, index: number) => void;
  onItemFinally?: (item: T, index: number) => void;
}

/**
 * Executes a batch of per-item async tasks with bounded concurrency, per-item
 * error isolation (`try / catch / finally`), and immediate short-circuiting on
 * account invalidation / mismatch / abort.
 */
export async function runBoundedImport<T, R>(
  items: readonly T[],
  worker: (item: T, index: number) => Promise<R>,
  options: BoundedRunOptions<T, R> = {}
): Promise<BoundedRunOutcome<T, R>> {
  const total = items.length;
  if (total === 0) {
    return {
      results: [],
      stoppedEarly: false,
      completedCount: 0,
      failedCount: 0,
      abortedCount: 0,
    };
  }

  const rawConcurrency = options.concurrency ?? DEFAULT_BULK_CONCURRENCY;
  const concurrency = Math.max(
    1,
    Math.min(MAX_BULK_CONCURRENCY, Math.floor(rawConcurrency) || DEFAULT_BULK_CONCURRENCY, total)
  );

  const results: Array<BoundedItemResult<T, R>> = new Array(total);
  let nextIndex = 0;
  let stoppedEarly = false;

  const canContinue = () =>
    !stoppedEarly && (options.shouldContinue ? options.shouldContinue() : true);

  async function runWorker(): Promise<void> {
    while (true) {
      if (!canContinue()) return;
      const idx = nextIndex;
      if (idx >= total) return;
      nextIndex += 1;

      const item = items[idx];
      try {
        options.onItemStart?.(item, idx);
      } catch {
        // Ignore observer callback errors so worker pool stays healthy
      }

      try {
        const value = await worker(item, idx);
        if (options.shouldStopAllOnResult?.(value, item) || !canContinue()) {
          stoppedEarly = true;
          results[idx] = { item, index: idx, status: "aborted", value };
          continue;
        }
        results[idx] = { item, index: idx, status: "fulfilled", value };
        try {
          options.onItemFulfilled?.(item, value, idx);
        } catch {
          // Isolate callback error
        }
      } catch (err) {
        if (options.shouldStopAllOnError?.(err, item) || !canContinue()) {
          stoppedEarly = true;
          results[idx] = { item, index: idx, status: "aborted", error: err };
          continue;
        }
        results[idx] = { item, index: idx, status: "rejected", error: err };
        try {
          options.onItemRejected?.(item, err, idx);
        } catch {
          // Isolate callback error
        }
      } finally {
        try {
          options.onItemFinally?.(item, idx);
        } catch {
          // Always finish cleanly
        }
      }
    }
  }

  const workers = Array.from({ length: concurrency }, () => runWorker());
  await Promise.all(workers);

  // Fill any unstarted items as aborted when stoppedEarly
  let completedCount = 0;
  let failedCount = 0;
  let abortedCount = 0;

  for (let i = 0; i < total; i++) {
    if (!results[i]) {
      results[i] = { item: items[i], index: i, status: "aborted" };
      stoppedEarly = true;
    }
    const status = results[i].status;
    if (status === "fulfilled") completedCount += 1;
    else if (status === "rejected") failedCount += 1;
    else abortedCount += 1;
  }

  return {
    results,
    stoppedEarly,
    completedCount,
    failedCount,
    abortedCount,
  };
}

export interface PendingQueueSyncItem {
  userId: string;
  canonicalUrl: string;
}

export interface PendingQueueSyncDeps<TItem extends PendingQueueSyncItem, TResult> {
  accountId: string;
  verifySessionOnce: () => Promise<boolean>;
  loadItems: () => Promise<TItem[]>;
  isCurrent: () => boolean;
  isAuthOrScopeError: (err: unknown) => boolean;
  onItemSyncing: (item: TItem) => Promise<void>;
  submitItem: (item: TItem) => Promise<TResult>;
  onItemSucceeded: (item: TItem, result: TResult) => Promise<void>;
  onItemFailed: (item: TItem, error: unknown) => Promise<void>;
  onAuthOrScopeError?: (error: unknown) => void;
  concurrency?: number;
}

/**
 * Syncs offline pending imports for a single account:
 * - Verifies session ONCE before iterating (never per item)
 * - Filters strictly to `item.userId === accountId`
 * - Runs with bounded concurrency and per-item failure isolation
 * - Stops immediately on account mismatch / 401 / scope invalidation without
 *   marking items failed or submitting them to a switched account
 */
export async function syncPendingImportsQueue<
  TItem extends PendingQueueSyncItem,
  TResult,
>(
  deps: PendingQueueSyncDeps<TItem, TResult>
): Promise<{
  verified: boolean;
  processed: number;
  succeeded: number;
  failed: number;
  stoppedEarly: boolean;
}> {
  if (!deps.isCurrent()) {
    return { verified: false, processed: 0, succeeded: 0, failed: 0, stoppedEarly: true };
  }

  const verified = await deps.verifySessionOnce().catch(() => false);
  if (!verified || !deps.isCurrent()) {
    return { verified: false, processed: 0, succeeded: 0, failed: 0, stoppedEarly: true };
  }

  const rawItems = await deps.loadItems();
  if (!deps.isCurrent()) {
    return { verified: true, processed: 0, succeeded: 0, failed: 0, stoppedEarly: true };
  }

  const items = rawItems.filter((it) => it.userId === deps.accountId);
  if (items.length === 0) {
    return { verified: true, processed: 0, succeeded: 0, failed: 0, stoppedEarly: false };
  }

  let succeeded = 0;
  let failed = 0;

  const outcome = await runBoundedImport(
    items,
    async (item) => {
      if (!deps.isCurrent()) {
        throw new Error("Account scope invalidated");
      }
      await deps.onItemSyncing(item);
      const res = await deps.submitItem(item);
      if (!deps.isCurrent()) {
        throw new Error("Account scope invalidated");
      }
      await deps.onItemSucceeded(item, res);
      return res;
    },
    {
      concurrency: deps.concurrency ?? DEFAULT_BULK_CONCURRENCY,
      shouldContinue: () => deps.isCurrent(),
      shouldStopAllOnError: (err) => {
        if (!deps.isCurrent() || deps.isAuthOrScopeError(err)) {
          deps.onAuthOrScopeError?.(err);
          return true;
        }
        return false;
      },
      onItemFulfilled: () => {
        succeeded += 1;
      },
      onItemRejected: (item, err) => {
        failed += 1;
        if (deps.isCurrent()) {
          void deps.onItemFailed(item, err).catch(() => undefined);
        }
      },
    }
  );

  return {
    verified: true,
    processed: items.length,
    succeeded,
    failed,
    stoppedEarly: outcome.stoppedEarly,
  };
}
