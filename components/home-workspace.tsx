"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  Check,
  CloudOff,
  CornerDownLeft,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import { PillSearchBar, type InventoryScope } from "@/components/pill-search-bar";
import { DitherRule, PixelEmptyShelf } from "@/components/pixel-art";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { ToolCard } from "@/components/tool-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { DEFAULT_BULK_CONCURRENCY, runBoundedImport } from "@/lib/api/bulk-import";
import { accountGuard } from "@/lib/offline/account-guard";
import { buildSearchIndex, searchIndexedTools } from "@/lib/search";
import type { ToolSummary } from "@/lib/types";
import { analyzeInput, type BulkParsedItem } from "@/lib/url-parser";
import { cn } from "@/lib/utils";

const PAGE_BATCH_SIZE = 24;

interface BulkItemRuntimeState {
  status: "idle" | "submitting" | "done" | "offline" | "error";
  error?: string;
  toolId?: string;
}

export function HomeWorkspace() {
  const router = useRouter();
  const {
    user,
    accountEpoch,
    isOnline,
    tools,
    toolsLoading,
    pendingImports,
    syncingPending,
    homeQuery,
    setHomeQuery,
    saveHomeScrollY,
    consumeHomeScrollY,
    addToolByUrl,
    retryPendingImport,
    removePendingImport,
    syncAllPendingImports,
  } = useToolbox();

  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const sentinelRef = React.useRef<HTMLDivElement>(null);
  const bulkRunIdRef = React.useRef<number>(0);
  const bulkSubmittingRef = React.useRef<boolean>(false);

  const [scope, setScope] = React.useState<InventoryScope>("all");
  const [bulkModeHint, setBulkModeHint] = React.useState(false);
  const [visibleCount, setVisibleCount] = React.useState(PAGE_BATCH_SIZE);
  const [singleSubmitting, setSingleSubmitting] = React.useState(false);
  const [singleFeedback, setSingleFeedback] = React.useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);

  const [bulkSubmitting, setBulkSubmitting] = React.useState(false);
  const [bulkStates, setBulkStates] = React.useState<
    Record<string, BulkItemRuntimeState>
  >({});

  // Clear ephemeral per-account UI state immediately on sign-out or account switch
  React.useEffect(() => {
    bulkRunIdRef.current += 1;
    setBulkStates({});
    setBulkSubmitting(false);
    setSingleSubmitting(false);
    setSingleFeedback(null);
    setBulkModeHint(false);
    setScope("all");
  }, [user?.id, accountEpoch]);

  // Auto-focus search input on load (PRD 37) and restore scroll position when returning
  React.useEffect(() => {
    const savedY = consumeHomeScrollY();
    if (savedY > 0) {
      requestAnimationFrame(() => {
        window.scrollTo({ top: savedY, behavior: "instant" as ScrollBehavior });
      });
    } else {
      inputRef.current?.focus();
    }
  }, [consumeHomeScrollY]);

  // Global keyboard shortcuts: `/` or Cmd+K focuses search pill
  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isEditing =
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      } else if (e.key === "/" && !isEditing) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  // Build canonical URL map for instant duplicate / existing detection
  const existingByCanonical = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const tool of tools) {
      if (tool.canonicalUrl) {
        map.set(tool.canonicalUrl, { id: tool.id, name: tool.name });
      }
    }
    return map;
  }, [tools]);

  const analysis = React.useMemo(
    () => analyzeInput(homeQuery, existingByCanonical),
    [homeQuery, existingByCanonical]
  );

  // Reset bulk runtime state when raw input changes
  React.useEffect(() => {
    bulkRunIdRef.current += 1;
    setBulkStates({});
  }, [homeQuery]);

  // Apply scope filter before indexing
  const scopedTools = React.useMemo(() => {
    if (scope === "top-rated") {
      return tools.filter(
        (t) =>
          t.community.status === "ready" &&
          t.community.positiveRate !== null &&
          t.community.positiveRate >= 60
      );
    }
    return tools;
  }, [tools, scope]);

  // Fast local search index (optimized for 1,000+ tools under 200ms p95)
  const searchIndex = React.useMemo(
    () => buildSearchIndex(scopedTools),
    [scopedTools]
  );

  const filteredTools = React.useMemo(() => {
    if (analysis.mode === "bulk-url") {
      return searchIndexedTools(searchIndex, "");
    }
    if (analysis.mode === "single-url" && analysis.singleUrl?.parsed.domain) {
      return searchIndexedTools(searchIndex, analysis.singleUrl.parsed.domain);
    }
    return searchIndexedTools(searchIndex, homeQuery);
  }, [analysis, searchIndex, homeQuery]);

  // Reset visible pagination window on query or scope change
  React.useEffect(() => {
    setVisibleCount(PAGE_BATCH_SIZE);
  }, [homeQuery, scope]);

  // Incremental infinite scroll
  React.useEffect(() => {
    const el = sentinelRef.current;
    if (!el) return;
    if (visibleCount >= filteredTools.length) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((prev) =>
            Math.min(prev + PAGE_BATCH_SIZE, filteredTools.length)
          );
        }
      },
      { rootMargin: "240px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [visibleCount, filteredTools.length]);

  const rememberScroll = React.useCallback(() => {
    saveHomeScrollY(window.scrollY);
  }, [saveHomeScrollY]);

  const handleAddSingleUrl = async () => {
    if (!analysis.singleUrl?.parsed.canonicalUrl || singleSubmitting || !user) return;

    if (analysis.singleUrl.existingToolId) {
      rememberScroll();
      router.push(`/tools/${encodeURIComponent(analysis.singleUrl.existingToolId)}`);
      return;
    }

    const originAccountId = user.id;
    const originEpoch = accountEpoch;
    setSingleSubmitting(true);
    setSingleFeedback(null);
    try {
      const res = await addToolByUrl(analysis.singleUrl.parsed.raw);
      if (!accountGuard.isCurrent(originAccountId, originEpoch) || res.aborted) {
        return;
      }

      if (res.ok) {
        if (res.offlineQueued) {
          setSingleFeedback({
            tone: "ok",
            text: "当前离线，已暂存为「待同步」，恢复联网后可一键写入。",
          });
        } else {
          setSingleFeedback({
            tone: "ok",
            text: res.created
              ? "已添加到 Toolbox，正在后台补全资料与截图。"
              : "该工具已在你的工具库中。",
          });
        }
        setHomeQuery("");
        setBulkModeHint(false);
        inputRef.current?.focus();
      } else {
        setSingleFeedback({
          tone: "error",
          text: res.error ?? "添加失败，请重试",
        });
      }
    } catch (err) {
      if (accountGuard.isCurrent(originAccountId, originEpoch)) {
        setSingleFeedback({
          tone: "error",
          text: err instanceof Error ? err.message : "添加失败，请重试",
        });
      }
    } finally {
      setSingleSubmitting(false);
    }
  };

  const submitOneBulkItem = async (
    item: BulkParsedItem,
    runContext?: { runId: number; accountId: string; epoch: number }
  ) => {
    if (!item.canonicalUrl || !user) return { aborted: true };
    const ctx = runContext ?? {
      runId: bulkRunIdRef.current,
      accountId: user.id,
      epoch: accountEpoch,
    };
    const isStillValid = () =>
      bulkRunIdRef.current === ctx.runId &&
      accountGuard.isCurrent(ctx.accountId, ctx.epoch);

    if (!isStillValid()) return { aborted: true };

    setBulkStates((prev) => ({
      ...prev,
      [item.id]: { status: "submitting" },
    }));

    let settledState: BulkItemRuntimeState | null = null;
    try {
      const res = await addToolByUrl(item.raw);
      if (!isStillValid() || res.aborted) {
        return { aborted: true };
      }
      if (res.ok) {
        settledState = {
          status: res.offlineQueued ? "offline" : "done",
          toolId: res.tool?.id,
        };
      } else {
        settledState = {
          status: "error",
          error: res.error ?? "写入失败",
        };
      }
      return { aborted: false };
    } catch (err) {
      if (!isStillValid()) {
        return { aborted: true };
      }
      settledState = {
        status: "error",
        error: err instanceof Error ? err.message : "写入失败",
      };
      return { aborted: false };
    } finally {
      if (isStillValid()) {
        const finalState: BulkItemRuntimeState = settledState ?? {
          status: "error",
          error: "写入失败",
        };
        setBulkStates((prev) => ({
          ...prev,
          [item.id]: finalState,
        }));
      }
    }
  };

  const handleBulkSubmit = async () => {
    if (!analysis.bulk || bulkSubmitting || bulkSubmittingRef.current || !user) return;
    const targets = analysis.bulk.items.filter(
      (item) =>
        item.category === "new" &&
        bulkStates[item.id]?.status !== "done" &&
        bulkStates[item.id]?.status !== "offline"
    );
    if (targets.length === 0) return;

    const runId = bulkRunIdRef.current;
    const originAccountId = user.id;
    const originEpoch = accountEpoch;
    const isStillValid = () =>
      bulkRunIdRef.current === runId &&
      accountGuard.isCurrent(originAccountId, originEpoch);

    bulkSubmittingRef.current = true;
    setBulkSubmitting(true);
    try {
      await runBoundedImport(
        targets,
        (item) =>
          submitOneBulkItem(item, {
            runId,
            accountId: originAccountId,
            epoch: originEpoch,
          }),
        {
          concurrency: DEFAULT_BULK_CONCURRENCY,
          shouldContinue: isStillValid,
          shouldStopAllOnResult: (res) => Boolean(res.aborted),
        }
      );
    } finally {
      bulkSubmittingRef.current = false;
      setBulkSubmitting(false);
    }
  };

  const handleInputKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
    if (e.key === "Escape") {
      setHomeQuery("");
      setBulkModeHint(false);
      setSingleFeedback(null);
      return;
    }

    if (
      e.key === "Enter" &&
      !e.shiftKey &&
      !bulkModeHint &&
      analysis.mode !== "bulk-url"
    ) {
      if (analysis.mode === "single-url") {
        e.preventDefault();
        handleAddSingleUrl();
        return;
      }
      if (
        analysis.mode === "search" &&
        filteredTools.length > 0 &&
        !filteredTools[0].offlinePending
      ) {
        e.preventDefault();
        rememberScroll();
        router.push(`/tools/${encodeURIComponent(filteredTools[0].id)}`);
      }
    }
  };

  const handleRetryEnrichment = async (tool: ToolSummary) => {
    if (!isOnline) return;
    await addToolByUrl(tool.canonicalUrl);
  };

  const visibleTools = filteredTools.slice(0, visibleCount);
  const remainingBulkNewCount = analysis.bulk
    ? analysis.bulk.items.filter(
        (item) =>
          item.category === "new" &&
          bulkStates[item.id]?.status !== "done" &&
          bulkStates[item.id]?.status !== "offline"
      ).length
    : 0;

  return (
    <div className="space-y-7">
      {/* Tactile Wide Pill Search + Elastic Circular Shortcuts + Single/Bulk URL Import */}
      <section aria-label="搜索与收藏" className="pt-2 pb-1 space-y-3.5">
        <PillSearchBar
          inputRef={inputRef}
          value={homeQuery}
          onChange={(value) => { setSingleFeedback(null); setHomeQuery(value); }}
          onKeyDown={handleInputKeyDown}
          analysis={analysis}
          scope={scope}
          onScopeChange={setScope}
          bulkModeHint={bulkModeHint}
          onToggleBulkMode={() => setBulkModeHint((prev) => !prev)}
          onNavigateFeed={() => {
            rememberScroll();
            router.push("/feed");
          }}
          onSingleUrlAction={handleAddSingleUrl}
          singleSubmitting={singleSubmitting}
          isOnline={isOnline}
        />

        {/* Single URL canonical confirmation bar */}
        {analysis.mode === "single-url" && analysis.singleUrl && (
          <div className="mx-auto flex max-w-[740px] flex-wrap items-center justify-between gap-2 rounded-[10px] border border-border bg-card px-4 py-2.5 text-[12px] shadow-[0_1px_0_rgba(19,18,16,0.05)]">
            <div className="flex items-center gap-2 min-w-0">
              <Badge variant="outline" className="font-mono text-[10.5px]">
                {analysis.singleUrl.existingToolId ? "已收藏" : "识别到网址"}
              </Badge>
              <span className="truncate font-mono text-[12px] text-foreground/90">
                {analysis.singleUrl.parsed.canonicalUrl}
              </span>
            </div>
            <span className="text-[11.5px] text-muted-foreground">
              按 Enter{" "}
              {analysis.singleUrl.existingToolId ? "查看已收藏工具" : "立即收藏"}
            </span>
          </div>
        )}

        {/* Bulk URL Panel per PRD 39 */}
        {analysis.mode === "bulk-url" && analysis.bulk && (
          <div className="field-plate mx-auto max-w-[740px] rounded-[11px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 text-[12px]">
                <span className="font-semibold text-foreground">批量识别结果</span>
                <Badge variant="brand" className="font-mono tabular-nums">
                  可新增 {analysis.bulk.newCount}
                </Badge>
                {analysis.bulk.existingCount > 0 && (
                  <Badge variant="secondary" className="font-mono tabular-nums">
                    已收藏 {analysis.bulk.existingCount}
                  </Badge>
                )}
                {analysis.bulk.duplicateCount > 0 && (
                  <Badge variant="outline" className="font-mono tabular-nums">
                    重复 {analysis.bulk.duplicateCount}
                  </Badge>
                )}
                {analysis.bulk.invalidCount > 0 && (
                  <Badge variant="negative" className="font-mono tabular-nums">
                    无效 {analysis.bulk.invalidCount}
                  </Badge>
                )}
              </div>

              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setHomeQuery("");
                    setBulkModeHint(false);
                  }}
                  disabled={bulkSubmitting}
                >
                  清空
                </Button>
                <Button
                  type="button"
                  variant="brand"
                  size="sm"
                  disabled={remainingBulkNewCount === 0 || bulkSubmitting}
                  onClick={handleBulkSubmit}
                >
                  {bulkSubmitting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Plus className="h-3.5 w-3.5" />
                  )}
                  <span>
                    {isOnline
                      ? `批量添加（${remainingBulkNewCount}）`
                      : `批量暂存（${remainingBulkNewCount}）`}
                  </span>
                </Button>
              </div>
            </div>

            <div className="max-h-56 overflow-y-auto divide-y divide-border/80 rounded-[8px] border border-border bg-[var(--surface-tint)]">
              {analysis.bulk.items.map((item) => {
                const runtime = bulkStates[item.id];
                return (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-mono text-[12px] text-foreground">
                        {item.canonicalUrl ?? item.raw}
                      </div>
                      {runtime?.error && (
                        <div className="mt-0.5 text-[11.5px] text-destructive">
                          {runtime.error}
                        </div>
                      )}
                      {item.category === "invalid" && item.reason && (
                        <div className="mt-0.5 text-[11.5px] text-muted-foreground">
                          {item.reason}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {item.category === "existing" && !runtime && (
                        <Badge variant="secondary">已收藏</Badge>
                      )}
                      {item.category === "duplicate" && (
                        <Badge variant="outline">输入重复</Badge>
                      )}
                      {item.category === "invalid" && (
                        <Badge variant="negative">无效</Badge>
                      )}
                      {item.category === "new" && !runtime && (
                        <Badge variant="outline">待添加</Badge>
                      )}
                      {runtime?.status === "submitting" && (
                        <Badge variant="outline">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          写入中
                        </Badge>
                      )}
                      {runtime?.status === "done" && (
                        <Badge variant="positive">
                          <Check className="h-3 w-3" />
                          已添加
                        </Badge>
                      )}
                      {runtime?.status === "offline" && (
                        <Badge variant="brand">已暂存</Badge>
                      )}
                      {runtime?.status === "error" && (
                        <>
                          <Badge variant="negative">失败</Badge>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => submitOneBulkItem(item)}
                            className="h-6 px-2 text-[11px]"
                          >
                            <RotateCcw className="h-3 w-3" />
                            重试
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Transient feedback notice */}
        {singleFeedback && (
          <div
            role="status"
            className={cn(
              "mx-auto flex max-w-[740px] items-center justify-between gap-2 rounded-[8px] border px-3.5 py-2 text-[12.5px]",
              singleFeedback.tone === "ok"
                ? "border-[var(--positive-border)] bg-[var(--positive-soft)] text-[var(--positive)]"
                : "border-[var(--negative-border)] bg-[var(--negative-soft)] text-[var(--negative)]"
            )}
          >
            <span>{singleFeedback.text}</span>
            <button
              type="button"
              onClick={() => setSingleFeedback(null)}
              className="opacity-70 hover:opacity-100 cursor-pointer"
              aria-label="关闭提示"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </section>

      {/* Offline Pending Queue Banner */}
      {pendingImports.length > 0 && (
        <section
          aria-label="待同步收藏队列"
          className="rounded-[10px] border border-[var(--brand-border)] bg-[var(--brand-soft)] p-4 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--brand-ink)]">
              <CloudOff className="h-4 w-4 shrink-0" />
              <span>
                本机有 {pendingImports.length} 条待同步网址
                {!isOnline && "（恢复联网后可同步）"}
              </span>
            </div>
            {isOnline && (
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={syncAllPendingImports}
                disabled={syncingPending}
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", syncingPending && "animate-spin")}
                />
                <span>{syncingPending ? "正在同步…" : "全部同步"}</span>
              </Button>
            )}
          </div>

          <div className="divide-y divide-[var(--brand-border)]/70 rounded-[8px] border border-[var(--brand-border)]/80 bg-card">
            {pendingImports.map((item) => (
              <div
                key={item.key}
                className="flex items-center justify-between gap-2 px-3 py-2 text-[12px]"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate font-mono text-foreground">
                    {item.canonicalUrl}
                  </div>
                  {item.error && (
                    <div className="text-[11px] text-destructive">{item.error}</div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <Badge variant={item.status === "failed" ? "negative" : "brand"}>
                    {item.status === "syncing"
                      ? "同步中"
                      : item.status === "failed"
                        ? "失败"
                        : "待同步"}
                  </Badge>
                  {isOnline && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => retryPendingImport(item)}
                      disabled={item.status === "syncing"}
                      className="h-6 px-2 text-[11px]"
                    >
                      重试
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => removePendingImport(item.canonicalUrl)}
                    className="rounded p-1 text-muted-foreground hover:bg-secondary hover:text-foreground cursor-pointer"
                    aria-label="移除待同步项"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Library Meta Strip */}
      <div className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-2 text-[12px] text-muted-foreground">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-[14px] font-semibold tracking-[-0.015em] text-foreground">
              {analysis.mode === "search"
                ? "筛选结果"
                : scope === "top-rated"
                  ? "高口碑工具"
                  : "个人工具库"}
            </h1>
            <span className="font-mono text-[12px] tabular-nums">
              {filteredTools.length}
              {(analysis.mode === "search" || scope !== "all") &&
              tools.length !== filteredTools.length
                ? ` / ${tools.length}`
                : ""}{" "}
              个工具
            </span>
          </div>

          <div className="flex items-center gap-3">
            {analysis.mode === "search" && filteredTools.length > 0 && (
              <span className="hidden sm:inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                <CornerDownLeft className="h-3 w-3" />
                <span>回车打开「{filteredTools[0].name}」</span>
              </span>
            )}
            <span className="hidden sm:inline font-mono text-[11px]">
              {analysis.mode === "search"
                ? "名称与域名精确命中优先"
                : "按收藏时间由近到远"}
            </span>
          </div>
        </div>

        <DitherRule />
      </div>

      {/* Tool Card Grid */}
      {toolsLoading ? (
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-[244px] rounded-[10px]" />
          ))}
        </div>
      ) : visibleTools.length > 0 ? (
        <>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleTools.map((tool) => (
              <ToolCard
                key={tool.id}
                tool={tool}
                onBeforeNavigate={rememberScroll}
                onRetryEnrichment={handleRetryEnrichment}
              />
            ))}
          </div>

          {visibleCount < filteredTools.length && (
            <div
              ref={sentinelRef}
              className="flex items-center justify-center py-6 text-[12px] text-muted-foreground"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  setVisibleCount((prev) =>
                    Math.min(prev + PAGE_BATCH_SIZE, filteredTools.length)
                  )
                }
              >
                继续加载（剩余 {filteredTools.length - visibleCount} 个）
              </Button>
            </div>
          )}
        </>
      ) : (
        <div className="field-plate flex flex-col items-center justify-center rounded-[12px] px-6 py-16 text-center dither-matrix-subtle">
          <PixelEmptyShelf className="h-14 w-24 mb-5" />
          {analysis.mode === "search" || scope !== "all" ? (
            <>
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-foreground">
                {analysis.mode === "search"
                  ? `未找到匹配「${homeQuery}」的工具`
                  : "暂无符合高口碑条件的工具"}
              </h2>
              <p className="mt-1.5 max-w-sm text-[13px] leading-relaxed text-muted-foreground">
                {analysis.mode === "search"
                  ? "试试更短的关键词、域名，或直接粘贴官网网址将其收藏到 Toolbox。"
                  : "需要近 90 天至少 5 位社区作者样本且好评率达到 60% 及以上。"}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-5"
                onClick={() => {
                  setHomeQuery("");
                  setScope("all");
                  inputRef.current?.focus();
                }}
              >
                查看全部工具
              </Button>
            </>
          ) : (
            <>
              <h2 className="text-[16px] font-semibold tracking-[-0.015em] text-foreground">
                你的工具库还是空的
              </h2>
              <p className="mt-1.5 max-w-md text-[13px] leading-relaxed text-muted-foreground">
                在上方搜索框粘贴任意软件官网或 GitHub 仓库地址（支持换行或中英文逗号批量粘贴），即可开始建立个人工具档案。
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
