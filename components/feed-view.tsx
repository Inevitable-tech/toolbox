"use client";

import { isTrafficSort, trafficScore, trafficSortLabels, type TrafficSort } from "@/lib/traffic";
import * as React from "react";
import { CloudOff, RefreshCw } from "lucide-react";
import { BayerDitherStrip } from "@/components/dither-primitives";
import { PixelFeedRadar } from "@/components/pixel-art";
import { ProductEventRow } from "@/components/product-event-row";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { StateButton } from "@/components/ui/state-button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { FeedLoadingRows } from "@/components/feed-loading";
import {
  fetchFeed,
  formatActionError,
  isAccountMismatchError,
  isUnauthorizedError,
  mergeFeedEvents,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import { readCachedFeed, writeCachedFeed } from "@/lib/offline/db";
import type { ProductEvent, ProductEventType } from "@/lib/types";
import { cn, formatZhDateTime } from "@/lib/utils";

type FeedTypeFilter = "all" | ProductEventType;

function isAbortError(err: unknown): boolean {
  return (
    isAccountScopeError(err) ||
    (Boolean(err) && typeof err === "object" && (err as { name?: unknown }).name === "AbortError")
  );
}

export function FeedView() {
  const { user, accountEpoch, isOnline, tools } = useToolbox();

  const [typeFilter, setTypeFilter] = React.useState<FeedTypeFilter>("all");
  const [toolFilter, setToolFilter] = React.useState<string>("all");

  const [sort, setSort] = React.useState<"latest" | "popular" | TrafficSort>("latest");
  const offlineTools = isOnline ? null : tools;
  const [events, setEvents] = React.useState<ProductEvent[]>([]);
  const [nextCursor, setNextCursor] = React.useState<string | null>(null);
  const [cachedAt, setCachedAt] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [loadingMore, setLoadingMore] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const sentinelRef = React.useRef<HTMLDivElement>(null);
  const eventsRef = React.useRef<ProductEvent[]>([]);
  const requestSeqRef = React.useRef<number>(0);
  const abortControllerRef = React.useRef<AbortController | null>(null);
  const paginationAbortRef = React.useRef<AbortController | null>(null);
  const displayedQuery = React.useRef<string | null>(null);
  const loadingMoreRef = React.useRef<boolean>(false);

  // Immediately clear feed state and cancel in-flight requests on account switch or sign-out
  React.useEffect(() => {
    requestSeqRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    paginationAbortRef.current?.abort();
    paginationAbortRef.current = null;
    displayedQuery.current = null;
    loadingMoreRef.current = false;
    eventsRef.current = [];
    setEvents([]);
    setNextCursor(null);
    setCachedAt(null);
    setError(null);
    setToolFilter("all");
    setLoading(Boolean(user));
    setLoadingMore(false);
  }, [user?.id, accountEpoch]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadFeed = React.useCallback(
    async (opts?: { reset?: boolean; cursor?: string | null }) => {
      if (!user) return;
      const isReset = opts?.reset ?? true;

      let scope;
      try {
        scope = accountGuard.captureScope(user.id, accountEpoch);
      } catch {
        return;
      }

      if (!isReset && (loadingMoreRef.current || !isOnline || !opts?.cursor)) {
        return;
      }

      let seq: number;
      let localController: AbortController;
      if (isReset) {
        requestSeqRef.current += 1;
        seq = requestSeqRef.current;
        abortControllerRef.current?.abort();
        paginationAbortRef.current?.abort();
        paginationAbortRef.current = null;
        localController = new AbortController();
        abortControllerRef.current = localController;
        loadingMoreRef.current = false;
      } else {
        seq = requestSeqRef.current;
        paginationAbortRef.current?.abort();
        localController = new AbortController();
        paginationAbortRef.current = localController;
        loadingMoreRef.current = true;
      }

      const isStillCurrent = () =>
        requestSeqRef.current === seq &&
        accountGuard.isCurrent(scope.accountId, scope.epoch);

      const query = JSON.stringify([typeFilter, toolFilter, sort]);
      if (isReset) {
        setError(null);
        // Hydrate cached default feed immediately for fast offline-first render
        if (!isOnline) {
          eventsRef.current = [];
          setEvents([]);
        }
        setNextCursor(null);
        setLoading(true);
        setLoadingMore(false);
        const cached = (sort === "latest" || (!isOnline && isTrafficSort(sort))) ? await readCachedFeed(scope.accountId) : null;
        if (!isStillCurrent()) return;

        if (cached) {
          setCachedAt(cached.cachedAt);
          if (!isOnline) {
            const filtered = cached.events.filter((ev) => {
              if (typeFilter !== "all" && ev.type !== typeFilter) return false;
              if (toolFilter !== "all" && ev.toolId !== toolFilter) return false;
              return true;
            });
            if (offlineTools && isTrafficSort(sort)) {
              const now = new Date();
              const scores = new Map(offlineTools.map(t => [t.id, trafficScore(t.traffic, sort, now)]));
              filtered.sort((a, b) => (scores.get(b.toolId) ?? -1) - (scores.get(a.toolId) ?? -1));
            }
            displayedQuery.current = query;
            eventsRef.current = filtered;
            setEvents(filtered);
            setNextCursor(null);
            setLoading(false);
            return;
          }
          if (typeFilter === "all" && toolFilter === "all" && eventsRef.current.length === 0) {
            displayedQuery.current = query;
            eventsRef.current = cached.events;
            setEvents(cached.events);
            setNextCursor(cached.nextCursor);
          }
        }
        if (!isOnline) {
          setLoading(false);
          return;
        }
        setLoading(true);
      } else {
        setLoadingMore(true);
      }

      try {
        const res = await fetchFeed(
          {
            cursor: isReset ? null : opts?.cursor,
            toolId: toolFilter,
            type: typeFilter,
            limit: 30,
            sort,
          },
          {
            accountId: scope.accountId,
            epoch: scope.epoch,
            signal: localController.signal,
          }
        );
        if (!isStillCurrent()) return;

        // Always merge against current eventsRef (never a stale React closure)
        const merged = mergeFeedEvents(eventsRef.current, res.events, isReset);
        displayedQuery.current = query;
        eventsRef.current = merged;
        setEvents(merged);
        setNextCursor(res.nextCursor);

        // Cache unfiltered feed stream in IndexedDB for offline browsing
        if (sort === "latest" && typeFilter === "all" && toolFilter === "all") {
          const ts = await writeCachedFeed(
            scope.accountId,
            merged,
            res.nextCursor,
            { epoch: scope.epoch }
          );
          if (ts && isStillCurrent()) {
            setCachedAt(ts);
          }
        }
      } catch (err) {
        if (
          !isStillCurrent() ||
          isAbortError(err) ||
          isAccountMismatchError(err) ||
          isUnauthorizedError(err)
        ) {
          return;
        }
        if (isReset && displayedQuery.current !== query) {
          eventsRef.current = [];
          setEvents([]);
        }
        setError(formatActionError(err, "暂时无法加载更新动态，请稍后重试。"));
      } finally {
        if (!isReset) {
          loadingMoreRef.current = false;
        }
        if (isStillCurrent()) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [user, accountEpoch, isOnline, typeFilter, toolFilter, sort, offlineTools]
  );

  React.useEffect(() => {
    void loadFeed({ reset: true });
    return () => {
      abortControllerRef.current?.abort();
      paginationAbortRef.current?.abort();
    };
  }, [loadFeed]);

  // Infinite scroll sentinel for cursor pagination
  React.useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !nextCursor || loading || loadingMore || !isOnline) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          loadFeed({ reset: false, cursor: nextCursor });
        }
      },
      { rootMargin: "220px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [nextCursor, loading, loadingMore, isOnline, loadFeed]);

  const staleEvent = events.find(
    (e) => e.sourceStatus === "error" || e.sourceStatus === "stale"
  );

  return (
    <div className="mx-auto max-w-[880px] space-y-5 pb-12">
      {/* Compact Masthead + Filter Controls */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h1 className="font-editorial text-[24px] sm:text-[26px] font-medium leading-tight tracking-[-0.02em] text-foreground">
            更新动态
          </h1>

          <div className="flex items-center gap-2">
            {!isOnline && cachedAt && (
              <Badge variant="outline" className="gap-1">
                <CloudOff className="h-3 w-3" />
                <span>离线 · {formatZhDateTime(cachedAt)}</span>
              </Badge>
            )}
            {isOnline && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loadFeed({ reset: true })}
                disabled={loading}
              >
                <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
                <span>刷新</span>
              </Button>
            )}
          </div>
        </div>

        <BayerDitherStrip cols={72} rows={3} direction="ltr" className="h-[5px]" />

        <div className="flex flex-col gap-2.5 pt-0.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          {/* Product Update Type Segmented Filter */}
          <div
            role="group"
            aria-label="按更新类型筛选"
            className="inline-flex w-fit items-center gap-0.5 rounded-[8px] border border-border bg-[var(--surface-well)]/85 p-0.5"
          >
            {(
              [
                { value: "all", label: "全部" },
                { value: "feature", label: "新功能" },
                { value: "update", label: "更新" },
              ] as const
            ).map((option) => (
              <button
                key={option.value}
                type="button"
                onClick={() => setTypeFilter(option.value)}
                aria-pressed={typeFilter === option.value}
                className={cn(
                  "touch-hit flex items-center gap-1.5 whitespace-nowrap rounded-[6px] px-2.5 py-1 text-[12px] font-medium transition-all cursor-pointer",
                  typeFilter === option.value
                    ? "bg-card text-foreground border border-border/90 shadow-[0_1px_0_rgba(15,23,38,0.06)]"
                    : "border border-transparent text-muted-foreground hover:text-foreground"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn("h-1.5 w-1.5 shrink-0 rounded-[1px] bg-[var(--brand)]", typeFilter !== option.value && "invisible")}
                />
                <span>{option.label}</span>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2 w-full sm:flex sm:w-auto sm:items-center">
            <div className="min-w-0 sm:w-[172px]">
              <Select
                value={sort}
                onValueChange={(val) => setSort(val as typeof sort)}
              >
                <SelectTrigger aria-label="动态排序" className="h-8 text-[12px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="latest">最新</SelectItem>
                  <SelectItem value="popular">近期热门</SelectItem>
                  {Object.entries(trafficSortLabels).map(([key, label]) => (
                    <SelectItem key={key} value={key}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="min-w-0 sm:w-[200px]">
              <Select value={toolFilter} onValueChange={setToolFilter}>
                <SelectTrigger aria-label="按工具筛选" className="h-8 text-[12px]">
                  <SelectValue placeholder="筛选工具" />
                </SelectTrigger>
                <SelectContent align="end">
                  <SelectItem value="all">全部工具（{tools.length}）</SelectItem>
                  {tools
                    .filter((t) => !t.offlinePending)
                    .map((tool) => (
                      <SelectItem key={tool.id} value={tool.id}>
                        {tool.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        </div>
      </div>

      <p aria-hidden={sort !== "popular" || undefined} className={cn("text-xs text-muted-foreground", sort !== "popular" && "invisible")}>
        按近 30 天打开原文的独立账号计，每人一次，权重每 7 天减半，至少 2 人上榜。
      </p>
      {/* Feed List */}
      {loading && events.length === 0 ? (
        <FeedLoadingRows />
      ) : events.length > 0 ? (
        <div aria-busy={loading || undefined} className="field-plate rounded-[11px] p-2 sm:p-3">
          <div className="divide-y divide-border/80">
            {events.map((ev) => (
              <ProductEventRow key={ev.id} event={ev} showToolName headingLevel={2} />
            ))}
          </div>

          <div ref={nextCursor && isOnline ? sentinelRef : undefined}
            className="flex h-12 items-center justify-center">
            {nextCursor && isOnline ? (
              <StateButton type="button" variant="outline" size="sm" busy={loadingMore}
                onClick={() => loadFeed({ reset: false, cursor: nextCursor })}>
                加载更多
              </StateButton>
            ) : !nextCursor ? (
              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">共 {events.length} 条</span>
            ) : null}
          </div>
        </div>
      ) : error ? (
        <div
          role="alert"
          className="field-plate flex flex-col items-center justify-center min-h-[28rem] rounded-[12px] px-6 py-12 text-center dither-matrix-subtle"
        >
          <PixelFeedRadar className="h-12 w-20 mb-4" />
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
            暂时无法加载更新动态
          </h2>
          {!error.startsWith("暂时无法加载更新动态") && (
            <p className="mt-1 text-[12.5px] text-muted-foreground">{error}</p>
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-4"
            onClick={() => loadFeed({ reset: true })}
          >
            重试
          </Button>
        </div>
      ) : (
        <div className="field-plate flex flex-col items-center justify-center min-h-[28rem] rounded-[12px] px-6 py-12 text-center dither-matrix-subtle">
          <PixelFeedRadar className="h-12 w-20 mb-4" />
          <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
            {sort === "popular"
              ? isOnline
                ? "当前筛选下，热度证据不足"
                : "联网后可查看近期热门"
              : !isOnline && !cachedAt
                ? "本机暂无动态缓存"
                : typeFilter !== "all" || toolFilter !== "all"
                  ? "当前筛选无动态"
                  : "暂无更新动态"}
          </h2>
          {!isOnline && !cachedAt && sort !== "popular" && (
            <p className="mt-1 text-[12.5px] text-muted-foreground">
              联网后加载。
            </p>
          )}
          {(sort === "popular" || typeFilter !== "all" || toolFilter !== "all") && (
            <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
              {sort === "popular" && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setSort("latest")}
                >
                  查看最新
                </Button>
              )}
              {(typeFilter !== "all" || toolFilter !== "all") && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setTypeFilter("all");
                    setToolFilter("all");
                  }}
                >
                  重置筛选
                </Button>
              )}
            </div>
          )}
        </div>
      )}
      {(staleEvent || (error && events.length > 0)) && <div className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto max-w-[520px] space-y-2">
      {staleEvent && (
        <div className="rounded-[8px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-2 text-[12px] text-[var(--warning)]">
          部分来源暂时失联
          {staleEvent.lastCheckedAt
            ? ` · ${formatZhDateTime(staleEvent.lastCheckedAt)}`
            : ""}
        </div>
      )}

      {error && events.length > 0 && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--negative)]"
        >
          <span>{error}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadFeed({ reset: true })}
          >
            重试
          </Button>
        </div>
      )}

      </div>}
    </div>
  );
}
