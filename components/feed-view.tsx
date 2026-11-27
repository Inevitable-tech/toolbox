"use client";

import * as React from "react";
import Link from "next/link";
import { CloudOff, Loader2, RefreshCw } from "lucide-react";
import { BayerDitherStrip } from "@/components/dither-primitives";
import { PixelFeedRadar } from "@/components/pixel-art";
import { ProductEventRow } from "@/components/product-event-row";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  fetchFeed,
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
  const loadingMoreRef = React.useRef<boolean>(false);

  // Immediately clear feed state and cancel in-flight requests on account switch or sign-out
  React.useEffect(() => {
    requestSeqRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    paginationAbortRef.current?.abort();
    paginationAbortRef.current = null;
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

      if (isReset) {
        setError(null);
        // Hydrate cached default feed immediately for fast offline-first render
        const cached = await readCachedFeed(scope.accountId);
        if (!isStillCurrent()) return;

        if (cached) {
          setCachedAt(cached.cachedAt);
          if (!isOnline) {
            const filtered = cached.events.filter((ev) => {
              if (typeFilter !== "all" && ev.type !== typeFilter) return false;
              if (toolFilter !== "all" && ev.toolId !== toolFilter) return false;
              return true;
            });
            eventsRef.current = filtered;
            setEvents(filtered);
            setNextCursor(null);
            setLoading(false);
            return;
          }
          if (typeFilter === "all" && toolFilter === "all" && eventsRef.current.length === 0) {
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
        eventsRef.current = merged;
        setEvents(merged);
        setNextCursor(res.nextCursor);

        // Cache unfiltered feed stream in IndexedDB for offline browsing
        if (typeFilter === "all" && toolFilter === "all") {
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
        setError(err instanceof Error ? err.message : "加载动态失败");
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
    [user, accountEpoch, isOnline, typeFilter, toolFilter]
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
    <div className="mx-auto max-w-[880px] space-y-6 pb-14">
      {/* Editorial Field-Guide Masthead — Strictly Product Updates Only */}
      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-editorial text-[26px] sm:text-[30px] font-medium leading-tight tracking-[-0.025em] text-foreground">
              产品更新动态
            </h1>
            <p className="mt-1 text-[13px] text-muted-foreground">
              按发生时间倒序汇总已收藏工具的新功能发布与一般更新，点击任意动态定位到工具详情。
            </p>
          </div>

          <div className="flex items-center gap-2">
            {!isOnline && cachedAt && (
              <Badge variant="outline" className="gap-1">
                <CloudOff className="h-3 w-3" />
                <span>离线缓存 · {formatZhDateTime(cachedAt)}</span>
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

        <BayerDitherStrip cols={72} rows={3} direction="ltr" className="h-[6px]" />
      </div>

      {/* Filter Toolbar */}
      <div className="field-plate flex flex-wrap items-center justify-between gap-3 rounded-[10px] p-2.5">
        {/* Product Update Type Segmented Filter */}
        <div
          role="group"
          aria-label="按更新类型筛选"
          className="flex items-center gap-1 rounded-[8px] border border-border bg-[var(--surface-well)]/80 p-0.5"
        >
          {(
            [
              { value: "all", label: "全部更新" },
              { value: "feature", label: "新功能" },
              { value: "update", label: "一般更新" },
            ] as const
          ).map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => setTypeFilter(option.value)}
              aria-pressed={typeFilter === option.value}
              className={cn(
                "flex items-center gap-1.5 rounded-[6px] px-3 py-1 text-[12.5px] font-medium transition-all cursor-pointer",
                typeFilter === option.value
                  ? "bg-card text-foreground border border-border/90 shadow-[0_1px_0_rgba(19,18,16,0.06)]"
                  : "border border-transparent text-muted-foreground hover:text-foreground"
              )}
            >
              {typeFilter === option.value && (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-[1px] bg-[var(--brand)] shrink-0"
                />
              )}
              <span>{option.label}</span>
            </button>
          ))}
        </div>

        {/* Tool Filter Select */}
        <div className="w-full sm:w-[230px]">
          <Select value={toolFilter} onValueChange={setToolFilter}>
            <SelectTrigger aria-label="按工具筛选">
              <SelectValue placeholder="筛选工具" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">全部已收藏工具（{tools.length}）</SelectItem>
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

      {staleEvent && (
        <div className="rounded-[8px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-2 text-[12px] text-[var(--warning)]">
          部分工具的官方更新来源暂时失联
          {staleEvent.lastCheckedAt
            ? ` · 上次成功检查：${formatZhDateTime(staleEvent.lastCheckedAt)}`
            : ""}
        </div>
      )}

      {error && (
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

      {/* Feed List */}
      {loading && events.length === 0 ? (
        <div className="field-plate rounded-[11px] p-4 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-12 w-full rounded-[7px]" />
          ))}
        </div>
      ) : events.length > 0 ? (
        <div className="field-plate rounded-[11px] p-2.5 sm:p-3.5">
          <div className="divide-y divide-border/80">
            {events.map((ev) => (
              <ProductEventRow key={ev.id} event={ev} showToolName />
            ))}
          </div>

          {nextCursor && isOnline && (
            <div
              ref={sentinelRef}
              className="flex items-center justify-center pt-4 pb-2"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={loadingMore}
                onClick={() => loadFeed({ reset: false, cursor: nextCursor })}
              >
                {loadingMore ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>加载中…</span>
                  </>
                ) : (
                  <span>加载更早动态</span>
                )}
              </Button>
            </div>
          )}

          {!nextCursor && (
            <div className="py-4 text-center font-mono text-[11.5px] text-muted-foreground">
              已显示全部产品更新动态
            </div>
          )}
        </div>
      ) : (
        <div className="field-plate flex flex-col items-center justify-center rounded-[12px] px-6 py-16 text-center dither-matrix-subtle">
          <PixelFeedRadar className="h-14 w-24 mb-5" />
          <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-foreground">
            {typeFilter !== "all" || toolFilter !== "all"
              ? "当前筛选条件下暂无动态"
              : "还没有产品更新动态"}
          </h2>
          <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted-foreground">
            {typeFilter !== "all" || toolFilter !== "all"
              ? "切换更新类型或查看全部工具以浏览更多发布记录。"
              : "收藏工具后，系统会每日监测其新功能发布与版本更新并汇聚在此。"}
          </p>
          <div className="mt-5 flex items-center gap-2">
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
            <Button asChild variant="secondary" size="sm">
              <Link href="/">前往工具库</Link>
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
