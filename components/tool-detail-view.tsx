"use client";

import * as React from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  CloudOff,
  ExternalLink,
  RefreshCw,
  Star,
} from "lucide-react";
import { CommunityReviewSection } from "@/components/community-review-section";
import { FieldSectionHeader } from "@/components/dither-primitives";
import { DitherRule } from "@/components/pixel-art";
import { ProductEventRow } from "@/components/product-event-row";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { ToolBanner } from "@/components/tool-banner";
import { ToolNotesSection } from "@/components/tool-notes-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  ApiError,
  fetchToolDetail,
  isAccountMismatchError,
  isUnauthorizedError,
  updateTool,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import {
  forgetTool,
  readCachedDetail,
  readCachedNotes,
  writeCachedDetail,
  writeCachedNotes,
} from "@/lib/offline/db";
import type { ProductEvent, ToolDetail, ToolNote, ToolSummary } from "@/lib/types";
import {
  cn,
  formatCompactNumber,
  formatZhDate,
  formatZhDateTime,
} from "@/lib/utils";

const ROADMAP_STATUS_LABELS: Record<
  string,
  { label: string; variant: "positive" | "brand" | "secondary" | "outline" }
> = {
  shipped: { label: "已上线", variant: "positive" },
  done: { label: "已上线", variant: "positive" },
  in_progress: { label: "进行中", variant: "brand" },
  planned: { label: "计划中", variant: "secondary" },
  exploring: { label: "探索中", variant: "outline" },
};

function summaryToFallbackDetail(summary: ToolSummary): ToolDetail {
  return {
    ...summary,
    description: summary.summary,
    communityDetail: {
      status: summary.community.status,
      windowDays: 90,
      sampleCount: summary.community.sampleCount,
      positiveCount: 0,
      negativeCount: 0,
      mixedCount: 0,
      neutralCount: 0,
      positiveRate: summary.community.positiveRate,
      negativeRate: null,
      mixedRate: null,
      neutralRate: null,
      platforms: [],
      positives: [],
      negatives: [],
      mixed: [],
    },
  };
}

export function ToolDetailView({ toolId }: { toolId: string }) {
  const searchParams = useSearchParams();
  const focusEventId = searchParams.get("event");

  const { user, accountEpoch, isOnline, tools, refreshCatalog } = useToolbox();

  const [detail, setDetail] = React.useState<ToolDetail | null>(null);
  const [notes, setNotes] = React.useState<ToolNote[]>([]);
  const [events, setEvents] = React.useState<ProductEvent[]>([]);
  const [cachedAt, setCachedAt] = React.useState<string | null>(null);
  const [hasFullDetail, setHasFullDetail] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [actionError, setActionError] = React.useState("");
  const [accessError, setAccessError] = React.useState<string | null>(null);

  const requestSeqRef = React.useRef<number>(0);
  const abortControllerRef = React.useRef<AbortController | null>(null);

  const catalogFallback = React.useMemo(
    () => tools.find((t) => t.id === toolId) ?? null,
    [tools, toolId]
  );
  const catalogFallbackRef = React.useRef<ToolSummary | null>(catalogFallback);
  catalogFallbackRef.current = catalogFallback;

  // Clear detail state immediately on account switch, sign-out, or toolId change
  React.useEffect(() => {
    requestSeqRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setDetail(null);
    setNotes([]);
    setEvents([]);
    setCachedAt(null);
    setHasFullDetail(false);
    setAccessError(null);
    setActionError("");
    setLoading(Boolean(user));
    setRefreshing(false);
  }, [user?.id, accountEpoch, toolId]); // eslint-disable-line react-hooks/exhaustive-deps

  const loadDetail = React.useCallback(
    async (isManual = false) => {
      if (!user) return;
      let scope;
      try {
        scope = accountGuard.captureScope(user.id, accountEpoch);
      } catch {
        return;
      }

      requestSeqRef.current += 1;
      const seq = requestSeqRef.current;
      abortControllerRef.current?.abort();
      const localController = new AbortController();
      abortControllerRef.current = localController;

      const isStillCurrent = () =>
        requestSeqRef.current === seq &&
        accountGuard.isCurrent(scope.accountId, scope.epoch);

      if (isManual) setRefreshing(true);

      // Step 1: Hydrate immediately from IndexedDB
      const [cachedDetail, cachedNotes] = await Promise.all([
        readCachedDetail(scope.accountId, toolId),
        readCachedNotes(scope.accountId, toolId),
      ]);
      if (!isStillCurrent()) return;

      const fallbackSummary = catalogFallbackRef.current;
      if (cachedDetail) {
        setDetail(cachedDetail.detail);
        setEvents(cachedDetail.events);
        setCachedAt(cachedDetail.cachedAt);
        setHasFullDetail(true);
        if (cachedNotes) {
          setNotes(cachedNotes.notes);
        }
        setLoading(false);
      } else if (fallbackSummary) {
        setDetail(summaryToFallbackDetail(fallbackSummary));
        setHasFullDetail(false);
        setLoading(false);
      }

      // Step 2: Fetch fresh detail when online
      if (!isOnline) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      try {
        setAccessError(null);
        const fresh = await fetchToolDetail(toolId, {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: localController.signal,
        });
        if (!isStillCurrent()) return;

        setDetail(fresh.tool);
        setNotes(fresh.notes);
        setEvents(fresh.events);
        setHasFullDetail(true);
        const savedTs = await writeCachedDetail(
          scope.accountId,
          toolId,
          fresh.tool,
          fresh.events,
          { epoch: scope.epoch }
        );
        await writeCachedNotes(scope.accountId, toolId, fresh.notes, {
          epoch: scope.epoch,
        });
        if (savedTs && isStillCurrent()) {
          setCachedAt(savedTs);
        }
      } catch (err) {
        if (
          !isStillCurrent() ||
          isAccountScopeError(err) ||
          (Boolean(err) && typeof err === "object" && (err as { name?: unknown }).name === "AbortError")
        ) {
          return;
        }
        if (isAccountMismatchError(err) || isUnauthorizedError(err)) {
          setDetail(null);
          setNotes([]);
          setEvents([]);
          return;
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAccessError(
            err.status === 404
              ? "未找到该工具，或你无权访问此详情页。"
              : "当前账号无权查看该工具详情，请确认登录账号。"
          );
          setDetail(null);
          setNotes([]);
          setEvents([]);
        } else if (!cachedDetail && !fallbackSummary) {
          setAccessError(err instanceof Error ? err.message : "加载详情失败");
        }
      } finally {
        if (isStillCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [user, accountEpoch, toolId, isOnline]
  );

  React.useEffect(() => {
    void loadDetail(false);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [loadDetail]);

  // If offline and initial catalog hadn't hydrated yet, apply catalog fallback once it arrives
  React.useEffect(() => {
    if (!detail && !accessError && catalogFallback) {
      setDetail(summaryToFallbackDetail(catalogFallback));
      setHasFullDetail(false);
      setLoading(false);
    }
  }, [detail, accessError, catalogFallback]);

  // Scroll to anchored event when jumped from Updates Feed
  React.useEffect(() => {
    if (!focusEventId || loading) return;
    const el = document.getElementById(`event-${focusEventId}`);
    if (el) {
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [focusEventId, loading, events.length]);

  async function changeTool(remove = false) {
    if (!user || refreshing || (remove && !window.confirm("移除这个工具及其个人笔记？"))) return;
    let scope;
    try {
      scope = accountGuard.captureScope(user.id, accountEpoch);
    } catch {
      return;
    }

    setRefreshing(true);
    setActionError("");
    try {
      await updateTool(toolId, remove ? "DELETE" : "POST", {
        accountId: scope.accountId,
        epoch: scope.epoch,
        signal: scope.signal,
      });
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;

      if (remove) {
        await forgetTool(scope.accountId, toolId, { epoch: scope.epoch });
        if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          window.location.assign("/");
        }
      } else {
        await refreshCatalog();
        if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          await loadDetail(true);
        }
      }
    } catch (err) {
      if (
        isAccountScopeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err) ||
        !accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        return;
      }
      setActionError("操作失败，请重试。");
    } finally {
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setRefreshing(false);
      }
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-[840px] space-y-6">
        <Skeleton className="h-7 w-28" />
        <Skeleton className="h-[280px] w-full rounded-[12px]" />
        <Skeleton className="h-36 w-full rounded-[11px]" />
        <Skeleton className="h-48 w-full rounded-[11px]" />
      </div>
    );
  }

  if (accessError || !detail) {
    return (
      <div className="mx-auto max-w-[640px] py-12">
        <div className="field-plate rounded-[12px] p-6 text-center space-y-3">
          <AlertCircle className="mx-auto h-6 w-6 text-muted-foreground" />
          <h1 className="text-[16px] font-semibold text-foreground">
            {accessError ?? "无法打开工具详情"}
          </h1>
          <p className="text-[13px] text-muted-foreground">
            {!isOnline
              ? "该工具尚未在本地缓存完整详情，请恢复联网后查看。"
              : "详情链接仅对收藏该工具的个人账号可见。"}
          </p>
          <div className="pt-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/">
                <ArrowLeft className="h-3.5 w-3.5" />
                返回工具库
              </Link>
            </Button>
          </div>
        </div>
      </div>
    );
  }

  const verifiedLinks: Array<{ label: string; href: string }> = [];
  if (detail.links.website) {
    verifiedLinks.push({ label: "官网", href: detail.links.website });
  }
  if (detail.links.github) {
    verifiedLinks.push({
      label: detail.links.repoOnly ? "项目仓库" : "GitHub",
      href: detail.links.github,
    });
  }
  if (detail.links.x) {
    verifiedLinks.push({ label: "X", href: detail.links.x });
  }

  const hasArchiveFields = Boolean(
    detail.mechanism ||
      (detail.roadmap && detail.roadmap.length > 0) ||
      detail.maker ||
      detail.pricing ||
      detail.popularity?.traffic ||
      detail.popularity?.githubStars
  );

  const staleSources = (detail.sources ?? []).filter(
    (s) => s.status === "error" || s.status === "stale"
  );

  return (
    <div className="mx-auto max-w-[840px] space-y-6 pb-14">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-[7px] px-2.5 py-1 -ml-2.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>返回工具库</span>
        </Link>

        <div className="flex items-center gap-2 text-[11.5px] text-muted-foreground">
          {actionError && (
            <span role="alert" className="text-[var(--negative)]">
              {actionError}
            </span>
          )}
          {isOnline && (
            <Button
              variant="ghost"
              size="sm"
              disabled={refreshing}
              onClick={() => changeTool(true)}
              className="hover:text-destructive"
            >
              移除
            </Button>
          )}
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
              onClick={() => changeTool()}
              disabled={refreshing}
              className="h-7 px-2.5 text-[12px]"
            >
              <RefreshCw className={cn("h-3 w-3", refreshing && "animate-spin")} />
              <span>刷新</span>
            </Button>
          )}
        </div>
      </div>

      {/* Hero Specimen Plate */}
      <header className="field-plate overflow-hidden rounded-[12px]">
        <ToolBanner
          name={detail.name}
          domain={detail.domain}
          screenshotUrl={detail.screenshotUrl}
          aspectClassName="aspect-[16/7.4]"
          size="detail"
          statusBadge={
            detail.enrichmentStatus === "pending" ||
            detail.enrichmentStatus === "enriching" ? (
              <Badge variant="outline" className="bg-card/95 backdrop-blur-xs">
                后台补全中
              </Badge>
            ) : detail.enrichmentStatus === "failed" ? (
              <Badge variant="warning">资料补全失败</Badge>
            ) : null
          }
        />

        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--surface-tint)] px-5 py-3.5 sm:px-6">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-mono text-[12px] text-foreground/80 truncate">
              {detail.domain}
            </span>
            {detail.aliases.length > 0 && (
              <span className="text-[12px] text-muted-foreground">
                · 别名：{detail.aliases.join("、")}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {verifiedLinks.map((item) => (
              <a
                key={item.label}
                href={item.href}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-[6px] border border-border bg-card px-2.5 py-1 text-[12px] font-medium text-foreground shadow-[0_1px_0_rgba(19,18,16,0.04)] transition-colors hover:border-foreground hover:text-[var(--brand-ink)]"
              >
                <span>{item.label}</span>
                <ExternalLink className="h-3 w-3 opacity-60" />
              </a>
            ))}
            {detail.enrichmentStatus === "failed" && isOnline && (
              <Button
                type="button"
                variant="brand"
                size="sm"
                onClick={() => changeTool()}
                disabled={refreshing}
              >
                <RefreshCw
                  className={cn("h-3 w-3", refreshing && "animate-spin")}
                />
                <span>重试补全</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Offline uncached detail notice */}
      {!isOnline && !hasFullDetail && (
        <div className="flex items-center gap-2 rounded-[10px] border border-border bg-[var(--surface-well)]/70 px-4 py-3 text-[13px] text-muted-foreground">
          <CloudOff className="h-4 w-4 shrink-0" />
          <span>当前离线且尚未缓存此工具的完整详情，以下展示本地目录摘要；完整资料、个人笔记与最近动态请联网后查看。</span>
        </div>
      )}

      {/* 1. 产品说明 */}
      {(detail.description || detail.tagline) && (
        <section
          aria-labelledby="section-overview"
          className="field-plate rounded-[11px] p-5 sm:p-6 space-y-3.5"
        >
          <FieldSectionHeader id="section-overview" title="产品说明" />
          {detail.tagline && (
            <p className="text-[15px] font-medium leading-snug text-foreground">
              {detail.tagline}
            </p>
          )}
          {detail.description && (
            <p className="text-[13.5px] leading-[1.75] text-foreground/85 whitespace-pre-line">
              {detail.description}
            </p>
          )}
        </section>
      )}

      {/* 2. 使用场景与特点 */}
      {(detail.useCases.length > 0 || detail.features.length > 0) && (
        <section
          aria-labelledby="section-usecases"
          className="field-plate rounded-[11px] p-5 sm:p-6 space-y-4"
        >
          <FieldSectionHeader id="section-usecases" title="使用场景与特点" />

          {detail.useCases.length > 0 && (
            <div className="space-y-2">
              {detail.useCases.map((uc, idx) => (
                <p
                  key={idx}
                  className="text-[13.5px] leading-[1.7] text-foreground/90"
                >
                  {uc}
                </p>
              ))}
            </div>
          )}

          {detail.features.length > 0 && (
            <ul className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 pt-1">
              {detail.features.map((feat, idx) => (
                <li
                  key={idx}
                  className="flex items-start gap-2.5 rounded-[8px] border border-border bg-[var(--surface-tint)] px-3.5 py-2.5 text-[13px] leading-snug text-foreground"
                >
                  <span
                    aria-hidden="true"
                    className="mt-1.5 h-1.5 w-1.5 shrink-0 bg-[var(--brand)]"
                  />
                  <span>{feat}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 3. 社区评价 */}
      <CommunityReviewSection community={detail.communityDetail} />

      {/* 4. 扩展档案（仅展示有资料的栏目，Newlearner Review 结构） */}
      {hasArchiveFields && (
        <section
          aria-labelledby="section-archive"
          className="field-plate rounded-[11px] p-5 sm:p-6 space-y-5"
        >
          <FieldSectionHeader
            id="section-archive"
            title="深度档案"
            meta={<span className="font-mono text-[11px]">仅展示已核实资料</span>}
          />

          {detail.mechanism && (
            <div className="space-y-1.5">
              <h3 className="font-mono text-[12px] font-medium text-muted-foreground">核心机制</h3>
              <p className="text-[13.5px] leading-[1.7] text-foreground/90">
                {detail.mechanism}
              </p>
            </div>
          )}

          {detail.roadmap && detail.roadmap.length > 0 && (
            <div className="space-y-2">
              <h3 className="font-mono text-[12px] font-medium text-muted-foreground">路线图</h3>
              <ul className="divide-y divide-border/80 rounded-[8px] border border-border bg-[var(--surface-tint)]">
                {detail.roadmap.map((item, idx) => {
                  const statusInfo =
                    ROADMAP_STATUS_LABELS[item.status.toLowerCase()] ?? {
                      label: item.status,
                      variant: "outline" as const,
                    };
                  return (
                    <li
                      key={idx}
                      className="flex flex-wrap items-baseline justify-between gap-2 px-3.5 py-2.5 text-[13px]"
                    >
                      <div className="space-y-0.5">
                        <span className="font-medium text-foreground">{item.title}</span>
                        {item.detail && (
                          <p className="text-[12.5px] text-muted-foreground">
                            {item.detail}
                          </p>
                        )}
                      </div>
                      <Badge variant={statusInfo.variant}>{statusInfo.label}</Badge>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {(detail.maker || detail.pricing) && (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {detail.maker && (
                <div className="rounded-[8px] border border-border bg-[var(--surface-tint)] p-4 space-y-1">
                  <div className="font-mono text-[11.5px] text-muted-foreground">
                    作者与团队
                  </div>
                  <div className="text-[13.5px] font-medium text-foreground">
                    {detail.maker.url ? (
                      <a
                        href={detail.maker.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 hover:text-[var(--brand-ink)]"
                      >
                        <span>{detail.maker.name ?? "官方团队"}</span>
                        <ExternalLink className="h-3 w-3 opacity-60" />
                      </a>
                    ) : (
                      detail.maker.name ?? "—"
                    )}
                  </div>
                  {detail.maker.summary && (
                    <p className="text-[12.5px] text-muted-foreground leading-relaxed">
                      {detail.maker.summary}
                    </p>
                  )}
                </div>
              )}

              {detail.pricing && (
                <div className="rounded-[8px] border border-border bg-[var(--surface-tint)] p-4 space-y-1">
                  <div className="font-mono text-[11.5px] text-muted-foreground">定价</div>
                  <div className="flex items-center gap-2 text-[13.5px] font-medium text-foreground">
                    <span>{detail.pricing.model ?? "公开定价"}</span>
                    {detail.pricing.url && (
                      <a
                        href={detail.pricing.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-[11.5px] font-normal text-muted-foreground hover:text-[var(--brand-ink)]"
                      >
                        <span>定价页</span>
                        <ExternalLink className="h-2.5 w-2.5" />
                      </a>
                    )}
                  </div>
                  {detail.pricing.summary && (
                    <p className="text-[12.5px] text-muted-foreground leading-relaxed">
                      {detail.pricing.summary}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Optional Popularity — hidden completely unless backed by real data */}
          {(detail.popularity?.traffic || detail.popularity?.githubStars) && (
            <div className="space-y-2">
              <h3 className="font-mono text-[12px] font-medium text-muted-foreground">流行度</h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {detail.popularity.traffic && (
                  <div className="rounded-[8px] border border-border bg-[var(--surface-tint)] p-4 space-y-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[12px] text-muted-foreground">
                        月访问量估算
                      </span>
                      {detail.popularity.traffic.scope === "sitewide" && (
                        <Badge variant="outline" className="text-[10.5px]">
                          全站口径
                        </Badge>
                      )}
                    </div>
                    <div className="font-editorial text-[24px] font-medium leading-none tabular-nums text-foreground">
                      {detail.popularity.traffic.formatted ??
                        formatCompactNumber(detail.popularity.traffic.monthlyVisits)}
                    </div>
                    {detail.popularity.traffic.trend &&
                      detail.popularity.traffic.trend.length > 1 && (
                        <MiniBarTrend points={detail.popularity.traffic.trend} />
                      )}
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {[
                        detail.popularity.traffic.region,
                        detail.popularity.traffic.source,
                        detail.popularity.traffic.sampledAt
                          ? `采样于 ${formatZhDate(detail.popularity.traffic.sampledAt)}`
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                )}

                {detail.popularity.githubStars && (
                  <div className="rounded-[8px] border border-border bg-[var(--surface-tint)] p-4 space-y-1.5">
                    <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                      <Star className="h-3.5 w-3.5" />
                      <span>GitHub Stars</span>
                    </div>
                    <div className="font-editorial text-[24px] font-medium leading-none tabular-nums text-foreground">
                      {detail.popularity.githubStars.count.toLocaleString("zh-CN")}
                    </div>
                    {detail.popularity.githubStars.sampledAt && (
                      <div className="font-mono text-[11px] text-muted-foreground">
                        采样于 {formatZhDate(detail.popularity.githubStars.sampledAt)}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 5. 个人笔记 */}
      {user && (hasFullDetail || isOnline) ? (
        <ToolNotesSection
          key={`${user.id}:${detail.id}:${accountEpoch}`}
          userId={user.id}
          accountEpoch={accountEpoch}
          toolId={detail.id}
          isOnline={isOnline}
          notes={notes}
          onNotesChange={setNotes}
        />
      ) : (
        <section className="field-plate rounded-[11px] p-5 sm:p-6 space-y-2.5">
          <FieldSectionHeader title="个人笔记" />
          <p className="text-[13px] text-muted-foreground">联网后查看并管理个人笔记。</p>
        </section>
      )}

      {/* 6. 最近动态（固定在详情底部，仅产品更新） */}
      <section
        aria-labelledby="section-timeline"
        className="field-plate rounded-[11px] p-5 sm:p-6 space-y-4"
      >
        <FieldSectionHeader
          id="section-timeline"
          title="最近动态"
          count={events.length}
          meta={<span>按日期倒序 · 仅追踪新功能与版本更新</span>}
        />

        {staleSources.length > 0 && (
          <div className="rounded-[8px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-2 text-[12px] text-[var(--warning)]">
            部分更新来源暂时失联
            {staleSources[0].lastCheckedAt
              ? ` · 上次成功检查：${formatZhDateTime(staleSources[0].lastCheckedAt)}`
              : ""}
          </div>
        )}

        <DitherRule />

        {!isOnline && !hasFullDetail ? (
          <p className="py-3 text-[13px] text-muted-foreground">
            联网后查看最近产品动态。
          </p>
        ) : events.length > 0 ? (
          <div className="divide-y divide-border/80 -mx-3">
            {events.map((ev) => (
              <ProductEventRow
                key={ev.id}
                event={ev}
                highlighted={focusEventId === ev.id}
              />
            ))}
          </div>
        ) : (
          <p className="py-3 text-[13px] text-muted-foreground">
            暂无收录到的产品更新动态，系统将每日自动检查官方发布与版本日志。
          </p>
        )}
      </section>
    </div>
  );
}

function MiniBarTrend({
  points,
}: {
  points: Array<{ month: string; value: number }>;
}) {
  const max = Math.max(...points.map((p) => p.value), 1);
  return (
    <div
      className="flex h-10 items-end gap-1 pt-1"
      aria-label="月访问量趋势"
    >
      {points.slice(-8).map((pt) => {
        const pct = Math.max(12, Math.round((pt.value / max) * 100));
        return (
          <div
            key={pt.month}
            title={`${pt.month}: ${formatCompactNumber(pt.value)}`}
            className="flex-1 rounded-t-[2px] bg-foreground/20 transition-colors hover:bg-[var(--brand)]"
            style={{ height: `${pct}%` }}
          />
        );
      })}
    </div>
  );
}
