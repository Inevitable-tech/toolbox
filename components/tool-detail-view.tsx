"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ChevronRight,
  CloudOff,
  ExternalLink,
  RefreshCw,
  Share2,
  X,
} from "lucide-react";
import { CommunityReviewSection } from "@/components/community-review-section";
import { FieldSectionHeader } from "@/components/dither-primitives";
import { ProductEventRow } from "@/components/product-event-row";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { ToolIdentityPlate } from "@/components/tool-identity-plate";
import { ToolNotesSection } from "@/components/tool-notes-section";
import { ToolPromptSection } from "@/components/tool-prompt-section";
import { ToolShareSheet } from "@/components/tool-share-sheet";
import { ToolSitePreview } from "@/components/tool-site-preview";
import { ToolTrafficSection } from "@/components/tool-traffic-section";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { ToolDetailSkeleton } from "@/components/tool-detail-skeleton";
import {
  ApiError,
  enrichmentRetryMessage,
  fetchToolDetail,
  formatActionError,
  isAccountMismatchError,
  isUnauthorizedError,
  retryToolEnrichment,
  updateTool,
} from "@/lib/api/client";
import {
  accountGuard,
  isAccountScopeError,
  syncToolShell,
} from "@/lib/offline/account-guard";
import {
  readCachedDetail,
  readCachedNotes,
  writeCachedDetail,
  writeCachedNotes,
} from "@/lib/offline/db";
import {
  SITE_PREVIEW_MEDIA,
  SITE_PREVIEW_PARAM,
  SITE_PREVIEW_VALUE,
  previewableSiteUrl,
} from "@/lib/link-preview";
import { xPostId } from "@/lib/x-post";
import { buildTrafficChartModel, latestMonthlyVisits, trafficLabel } from "@/lib/traffic";
import type { ProductEvent, SavedPrompt, ToolDetail, ToolNote, ToolSummary } from "@/lib/types";
import {
  cn,
  formatZhDate,
  formatZhDateTime,
} from "@/lib/utils";

const ROADMAP_STATUS_LABELS: Record<string, { label: string; toneClass: string }> = {
  shipped: { label: "已上线", toneClass: "text-[var(--positive)]" },
  done: { label: "已上线", toneClass: "text-[var(--positive)]" },
  in_progress: { label: "进行中", toneClass: "text-[var(--brand-ink)]" },
  planned: { label: "计划中", toneClass: "text-muted-foreground" },
  exploring: { label: "探索中", toneClass: "text-muted-foreground" },
};

function subscribeSitePreviewMedia(onChange: () => void) {
  const query = window.matchMedia(SITE_PREVIEW_MEDIA);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

function useSitePreviewLayout() {
  return React.useSyncExternalStore(
    subscribeSitePreviewMedia,
    () => window.matchMedia(SITE_PREVIEW_MEDIA).matches,
    () => false
  );
}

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
      neutral: [],
    },
  };
}

export function ToolDetailView({ toolId }: { toolId: string }) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const focusEventId = searchParams.get("event");
  const sitePreviewRequested = searchParams.get(SITE_PREVIEW_PARAM) === SITE_PREVIEW_VALUE;
  const sitePreviewLayout = useSitePreviewLayout();

  const {
    user,
    accountEpoch,
    isOnline,
    tools,
    refreshCatalog,
    removeSavedTool,
    forgetMissingTool,
    upsertLocalTool,
  } = useToolbox();

  const [detail, setDetail] = React.useState<ToolDetail | null>(null);
  const [notes, setNotes] = React.useState<ToolNote[]>([]);
  const [events, setEvents] = React.useState<ProductEvent[]>([]);
  const detailRef = React.useRef<ToolDetail | null>(detail);
  detailRef.current = detail;
  const eventsRef = React.useRef<ProductEvent[]>(events);
  eventsRef.current = events;
  const [cachedAt, setCachedAt] = React.useState<string | null>(null);
  const [hasFullDetail, setHasFullDetail] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [refreshing, setRefreshing] = React.useState(false);
  const [shareOpen, setShareOpen] = React.useState(false);
  const shareTriggerRef = React.useRef<HTMLButtonElement>(null);
  // The site preview opens the same share sheet; focus returns to whichever control opened it.
  const shareReturnFocusRef = React.useRef<HTMLElement | null>(null);
  const handleShareOpenChange = React.useCallback((next: boolean) => {
    setShareOpen(next);
    // The sheet has no Radix trigger, so hand focus back to the opener on close.
    if (!next) {
      const target = shareReturnFocusRef.current ?? shareTriggerRef.current;
      shareReturnFocusRef.current = null;
      window.requestAnimationFrame(() => target?.focus());
    }
  }, []);
  const [noteSheetOpen, setNoteSheetOpen] = React.useState(false);
  const [promptNotesOpen, setPromptNotesOpen] = React.useState(false);
  const inlineNotesRef = React.useRef<HTMLDivElement>(null);
  const noteSheetPlaceholderHeight = React.useRef(0);
  const noteReturnFocusRef = React.useRef<HTMLButtonElement>(null);
  React.useEffect(() => {
    setShareOpen(false);
    setNoteSheetOpen(false);
    setPromptNotesOpen(false);
  }, [toolId, user?.id, accountEpoch]);

  // The preview lives in history (?preview=site) so system back closes it.
  const websiteLinkRef = React.useRef<HTMLAnchorElement>(null);
  const sitePreviewPushedRef = React.useRef(false);
  const wasSitePreviewRequestedRef = React.useRef(sitePreviewRequested);
  React.useEffect(() => {
    const wasRequested = wasSitePreviewRequestedRef.current;
    wasSitePreviewRequestedRef.current = sitePreviewRequested;
    if (!sitePreviewRequested) {
      sitePreviewPushedRef.current = false;
      if (wasRequested) {
        window.requestAnimationFrame(() => websiteLinkRef.current?.focus({ preventScroll: true }));
      }
    }
  }, [sitePreviewRequested]);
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

      const [cachedDetail, cachedNotes] = await Promise.all([
        readCachedDetail(scope.accountId, toolId).catch(() => null),
        readCachedNotes(scope.accountId, toolId).catch(() => null),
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
      } else if (!isOnline && fallbackSummary) {
        setDetail(summaryToFallbackDetail(fallbackSummary));
        setHasFullDetail(false);
        setLoading(false);
      }

      if (!isOnline) {
        setLoading(false);
        setRefreshing(false);
        return;
      }

      let freshDetailReceived = false;
      try {
        setAccessError(null);
        const fresh = await fetchToolDetail(toolId, {
          accountId: scope.accountId,
          epoch: scope.epoch,
          signal: localController.signal,
        });
        if (!isStillCurrent()) return;

        freshDetailReceived = true;
        setLoading(false);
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
          // Keep this route's document so the detail reopens offline.
          void syncToolShell(toolId, "cache");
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
        if (err instanceof ApiError && err.status === 404) {
          // The bookmark is gone for this account (removed in another tab or
          // device). Its cached detail and private notes must not stay readable.
          const previouslySaved = Boolean(cachedDetail || fallbackSummary);
          void forgetMissingTool(scope.accountId, toolId, scope.epoch);
          if (previouslySaved) {
            router.replace("/");
            return;
          }
        }
        if (err instanceof ApiError && (err.status === 403 || err.status === 404)) {
          setAccessError(
            err.status === 404
              ? "未找到该工具，或无权访问。"
              : "当前账号无权查看该工具。"
          );
          setDetail(null);
          setNotes([]);
          setEvents([]);
        } else if (!cachedDetail && !freshDetailReceived) {
          setAccessError(formatActionError(err, "无法加载工具详情，请重试。"));
        }
      } finally {
        if (isStillCurrent()) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [user, accountEpoch, toolId, isOnline, forgetMissingTool, router]
  );

  React.useEffect(() => {
    void loadDetail(false);
    return () => {
      abortControllerRef.current?.abort();
    };
  }, [loadDetail]);

  React.useEffect(() => {
    if (!isOnline && !detail && !accessError && catalogFallback) {
      setDetail(summaryToFallbackDetail(catalogFallback));
      setHasFullDetail(false);
      setLoading(false);
    }
  }, [detail, accessError, catalogFallback, isOnline]);

  React.useEffect(() => {
    if (!focusEventId || loading) return;
    const el = document.getElementById(`event-${focusEventId}`);
    if (el) {
      requestAnimationFrame(() => {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      });
    }
  }, [focusEventId, loading, events.length]);

  const handlePromptSaved = React.useCallback(
    async (
      updatedSummary: ToolSummary,
      scope: { accountId: string; epoch: number }
    ) => {
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
      const current = detailRef.current;
      const nextDetail: ToolDetail =
        current && current.id === updatedSummary.id
          ? { ...current, ...updatedSummary }
          : summaryToFallbackDetail(updatedSummary);
      setDetail(nextDetail);
      upsertLocalTool(updatedSummary);
      const savedTs = await writeCachedDetail(
        scope.accountId,
        updatedSummary.id,
        nextDetail,
        eventsRef.current,
        { epoch: scope.epoch }
      ).catch(() => null);
      if (savedTs && accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setCachedAt(savedTs);
      }
    },
    [upsertLocalTool]
  );

  async function changeTool(action: "remove" | "retry" | "refresh") {
    const remove = action === "remove";
    if (!user || refreshing || (remove && !window.confirm("移除这个工具及其个人笔记？"))) return;
    let scope;
    try {
      scope = accountGuard.captureScope(user.id, accountEpoch);
    } catch {
      return;
    }

    const currentDetail = detailRef.current;
    const currentUrl = currentDetail?.canonicalUrl ? URL.parse(currentDetail.canonicalUrl) : null;
    const currentIsPrompt = Boolean(
      currentDetail?.prompt || (currentUrl && xPostId(currentUrl.hostname, currentUrl.pathname))
    );

    setRefreshing(true);
    setActionError("");
    try {
      if (remove) {
        // A repeated removal is complete when the server confirms the bookmark is absent.
        const result = await removeSavedTool(scope.accountId, toolId, scope.epoch, scope.signal);
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch) || result.accountMismatch) return;
        if (result.ok) router.replace("/");
        else setActionError(result.error || "移除失败，请重试。");
        return;
      }

      const options = { accountId: scope.accountId, epoch: scope.epoch, signal: scope.signal };
      if (action === "retry") {
        const retry = await retryToolEnrichment(toolId, options);
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
        if (retry.state !== "queued") setActionError(enrichmentRetryMessage(retry));
      } else if (!currentIsPrompt) {
        await updateTool(toolId, "POST", options);
        if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
      }
      await refreshCatalog();
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) await loadDetail(true);
    } catch (err) {
      if (
        isAccountScopeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err) ||
        !accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        return;
      }
      setActionError(
        formatActionError(
          err,
          remove
            ? "未能确认移除结果，请联网后重试。"
            : "刷新失败，请检查网络后重试。"
        )
      );
    } finally {
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setRefreshing(false);
      }
    }
  }

  const sitePreviewUrl =
    typeof window === "undefined"
      ? null
      : previewableSiteUrl(detail?.links.website, window.location.origin);

  const openSitePreview = (event: React.MouseEvent<HTMLAnchorElement>) => {
    // Modified clicks, desktop layouts and offline taps keep the native link.
    if (
      !sitePreviewUrl ||
      !isOnline ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey ||
      !window.matchMedia(SITE_PREVIEW_MEDIA).matches
    ) {
      return;
    }
    event.preventDefault();
    const next = new URL(window.location.href);
    next.searchParams.set(SITE_PREVIEW_PARAM, SITE_PREVIEW_VALUE);
    window.history.pushState(null, "", next.toString());
    sitePreviewPushedRef.current = true;
  };

  const closeSitePreview = () => {
    if (sitePreviewPushedRef.current) {
      sitePreviewPushedRef.current = false;
      window.history.back();
    } else {
      const next = new URL(window.location.href);
      next.searchParams.delete(SITE_PREVIEW_PARAM);
      router.replace(next.pathname + next.search + next.hash, { scroll: false });
    }
  };

  if (loading) return <ToolDetailSkeleton />;

  if (accessError || !detail) {
    return (
      <div className="mx-auto max-w-[600px] py-12">
        <div className="field-plate rounded-[12px] p-6 text-center space-y-3">
          <AlertCircle className="mx-auto h-5 w-5 text-muted-foreground" />
          <h1 className="text-[15.5px] font-semibold text-foreground">
            {accessError ?? "无法打开工具详情"}
          </h1>
          <div className="pt-1">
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

  const url = URL.parse(detail.canonicalUrl);
  const isPrompt = Boolean(detail.prompt) || Boolean(url && xPostId(url.hostname, url.pathname));
  const effectivePrompt: SavedPrompt | null = isPrompt
    ? detail.prompt ?? {
        title: detail.name || "X 提示词",
        text: detail.promptText ?? "",
        category: "general",
        version: 0,
      }
    : null;
  const verifiedLinks: React.ComponentProps<typeof ToolIdentityPlate>["links"] = [];
  if (detail.links.website) {
    verifiedLinks.push(
      sitePreviewUrl
        ? {
            label: "官网",
            href: detail.links.website,
            onClick: openSitePreview,
            ref: websiteLinkRef,
          }
        : { label: "官网", href: detail.links.website }
    );
  }
  if (detail.links.github) {
    verifiedLinks.push({
      label: detail.links.repoOnly ? "仓库" : "GitHub",
      href: detail.links.github,
    });
  }
  if (detail.links.x) {
    verifiedLinks.push({ label: isPrompt ? "X 原帖" : "X", href: detail.links.x });
  }

  const hasOverviewBody = !isPrompt && Boolean(
    detail.tagline ||
      detail.description ||
      detail.useCases.length > 0 ||
      detail.features.length > 0
  );

  const hasArchiveFields = Boolean(
    detail.mechanism ||
      (detail.roadmap && detail.roadmap.length > 0) ||
      detail.maker ||
      detail.pricing ||
      detail.popularity?.githubStars
  );

  const staleSources = (detail.sources ?? []).filter(
    (s) => s.status === "error" || s.status === "stale"
  );

  const isEnriching =
    detail.enrichmentStatus === "pending" || detail.enrichmentStatus === "enriching";
  const isEnrichmentFailed = detail.enrichmentStatus === "failed";

  const community = detail.communityDetail;
  const hasCommunityPoints =
    community.positives.length > 0 ||
    community.negatives.length > 0 ||
    community.mixed.length > 0 ||
    (community.neutral?.length ?? 0) > 0;
  const showCommunitySection = !isPrompt && (
    hasCommunityPoints || community.sampleCount > 0 || community.status === "source_error"
  );

  const trafficModel = buildTrafficChartModel(detail.traffic);
  const hasTrafficEngagement = Boolean(
    detail.traffic &&
      ((detail.traffic.duration != null && Number.isFinite(detail.traffic.duration)) ||
        (detail.traffic.pages != null && Number.isFinite(detail.traffic.pages)) ||
        (detail.traffic.bounce != null && Number.isFinite(detail.traffic.bounce)))
  );
  const showTrafficSection = trafficModel.status !== "empty" || hasTrafficEngagement;

  const canShare = Boolean(user && isOnline);
  const canWriteNote = Boolean(user && (hasFullDetail || isOnline));
  const showSitePreview = Boolean(sitePreviewRequested && sitePreviewLayout && sitePreviewUrl);

  const showTimelineSection =
    events.length > 0 || staleSources.length > 0 || (!isOnline && !hasFullDetail);

  const pendingFooterItems: string[] = [];
  const missingFooterItems: string[] = [];

  if (isEnriching) {
    pendingFooterItems.push("资料");
  }
  if (!showCommunitySection) {
    if (community.status === "not_started") {
      pendingFooterItems.push("社区评价");
    } else {
      missingFooterItems.push(`近 ${community.windowDays} 天暂无公开反馈`);
    }
  }
  if (!showTrafficSection) {
    if (isEnriching) {
      pendingFooterItems.push("访问量");
    } else {
      missingFooterItems.push(detail.traffic ? "暂无完整月份访问量" : "暂无月度访问量");
    }
  }
  if (!showTimelineSection) {
    if (isEnriching) {
      pendingFooterItems.push("产品动态");
    } else {
      missingFooterItems.push("暂无更新记录");
    }
  }

  return (
    <div className="mx-auto max-w-[840px] space-y-5 pb-4 sm:pb-6">
      {/* Compact Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="touch-hit inline-flex items-center gap-1.5 rounded-[7px] px-2 py-1 -ml-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>工具库</span>
        </Link>

        <div className="flex items-center gap-1.5 sm:gap-2 text-[12px] text-muted-foreground">
          {!isOnline && cachedAt && (
            <Badge variant="outline" className="gap-1">
              <CloudOff className="h-3 w-3" />
              <span>离线 · {formatZhDateTime(cachedAt)}</span>
            </Badge>
          )}
          {isOnline && (
            <>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={refreshing}
                onClick={() => changeTool("remove")}
                className="touch-hit h-7 px-2 sm:px-2.5 text-[12px] hover:text-destructive"
              >
                移除
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => changeTool("refresh")}
                disabled={refreshing}
                className="touch-hit h-7 px-2.5 text-[12px]"
              >
                <RefreshCw className={cn("h-3 w-3", refreshing && "animate-spin")} />
                <span>刷新</span>
              </Button>
            </>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[520px] items-center justify-between gap-2 rounded-[9px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-3.5 py-2 text-[12.5px] text-[var(--negative)]"
        >
          <span className="flex min-w-0 items-center gap-2">
            <AlertCircle className="h-3.5 w-3.5 shrink-0" />
            <span className="break-words">{actionError}</span>
          </span>
          <button
            type="button"
            onClick={() => setActionError("")}
            aria-label="关闭错误提示"
            className="touch-hit shrink-0 rounded p-0.5 opacity-75 transition-opacity hover:opacity-100 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {user && isOnline && (
        <ToolShareSheet
          open={shareOpen}
          onOpenChange={handleShareOpenChange}
          toolId={toolId}
          toolName={detail.name}
          toolDomain={detail.domain}
          userId={user.id}
          accountEpoch={accountEpoch}
        />
      )}
      {showSitePreview && sitePreviewUrl && (
        <ToolSitePreview
          url={sitePreviewUrl}
          name={detail.name}
          domain={detail.domain}
          summary={detail.tagline || detail.summary || detail.description}
          screenshotUrl={detail.screenshotUrl}
          screenshotCapturedAt={detail.screenshotCapturedAt}
          unavailableReason={user ? "联网后可用" : "登录后可用"}
          visits={latestMonthlyVisits(detail.traffic)}
          visitsLabel={trafficLabel(detail.traffic, undefined, { exact: true })}
          onClose={closeSitePreview}
          onShare={
            canShare
              ? (trigger) => {
                  shareReturnFocusRef.current = trigger;
                  setShareOpen(true);
                }
              : undefined
          }
          onWriteNote={canWriteNote ? (trigger) => {
            noteReturnFocusRef.current = trigger;
            noteSheetPlaceholderHeight.current = inlineNotesRef.current?.offsetHeight ?? 0;
            setNoteSheetOpen(true);
          } : undefined}
        />
      )}

      {/* The preview's Write note reuses the authenticated notes section in a bottom sheet. */}
      {user && canWriteNote && (
        <Dialog open={noteSheetOpen} onOpenChange={setNoteSheetOpen}>
          <DialogContent
            aria-describedby={undefined}
            onCloseAutoFocus={(event) => {
              const trigger = noteReturnFocusRef.current;
              noteReturnFocusRef.current = null;
              if (trigger?.isConnected) {
                event.preventDefault();
                trigger.focus();
              }
            }}
            className="left-0 right-0 bottom-0 top-auto max-h-[85dvh] w-full max-w-none translate-x-0 translate-y-0 overflow-y-auto rounded-t-[16px] rounded-b-none border-x-0 border-b-0 px-4 pt-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:left-1/2 sm:right-auto sm:bottom-auto sm:top-1/2 sm:w-[calc(100%-2rem)] sm:max-w-[468px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-[12px] sm:border sm:p-5"
          >
            <DialogTitle className="sr-only">写笔记 · {detail.name}</DialogTitle>
            {noteSheetOpen && (
              <ToolNotesSection
                key={`${user.id}:${detail.id}:${accountEpoch}`}
                userId={user.id}
                accountEpoch={accountEpoch}
                toolId={detail.id}
                isOnline={isOnline}
                notes={notes}
                onNotesChange={setNotes}
                variant="sheet"
              />
            )}
          </DialogContent>
        </Dialog>
      )}

      {/* Unified Specimen Dossier: Banner + Clean Identity Band + Overview/UseCases/Features */}
      <article className="field-plate overflow-hidden rounded-[12px]">
        <ToolIdentityPlate
          name={detail.name}
          domain={detail.domain}
          aliases={detail.aliases}
          canonicalUrl={detail.canonicalUrl}
          screenshotUrl={detail.screenshotUrl}
          statusBadge={
            isEnriching ? (
              <Badge variant="outline" className="bg-card/95 backdrop-blur-xs">
                {isPrompt ? "导入中" : "补全中"}
              </Badge>
            ) : isEnrichmentFailed ? (
              <Badge variant="warning">{isPrompt ? "导入失败" : "补全失败"}</Badge>
            ) : null
          }
          links={verifiedLinks}
          linkActions={
            isOnline && (user || isEnrichmentFailed) ? (
              <>
                {isEnrichmentFailed && isOnline && (
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={() => changeTool("retry")}
                    disabled={refreshing}
                  >
                    <RefreshCw className={cn("h-3 w-3", refreshing && "animate-spin")} />
                    <span>重试</span>
                  </Button>
                )}
                {/* Quiet secondary action: sits with the outbound links instead of a full-width CTA. */}
                {user && isOnline && (
                  <button
                    ref={shareTriggerRef}
                    type="button"
                    aria-haspopup="dialog"
                    aria-expanded={shareOpen}
                    onClick={() => setShareOpen(true)}
                    className={cn(
                      "touch-hit inline-flex items-center gap-1 rounded-[6px] border border-border bg-transparent px-2.5 py-1.5 text-[12px] font-medium text-muted-foreground cursor-pointer",
                      "transition-colors hover:border-[var(--brand)] hover:bg-card hover:text-[var(--brand-ink)]",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:ring-offset-1"
                    )}
                  >
                    <Share2 aria-hidden="true" className="h-3 w-3" />
                    <span>分享</span>
                  </button>
                )}
              </>
            ) : null
          }
        />

        {/* Actionable Enrichment Failure Notice */}
        {isEnrichmentFailed && detail.enrichmentError && (
          <div
            role="alert"
            className="mx-4 mt-4 sm:mx-6 flex items-start gap-2 rounded-[8px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--warning)]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <div className="min-w-0">
              <span>
                {isPrompt ? "X 帖子自动读取失败" : "网页资料补全失败"}：{detail.enrichmentError}
              </span>
            </div>
          </div>
        )}

        {isPrompt && effectivePrompt && user && (
          <ToolPromptSection
            key={`${user.id}:${detail.id}:${accountEpoch}`}
            userId={user.id}
            accountEpoch={accountEpoch}
            toolId={detail.id}
            sourceUrl={detail.links.x ?? detail.canonicalUrl}
            prompt={effectivePrompt}
            enrichmentStatus={detail.enrichmentStatus}
            enrichmentError={detail.enrichmentError}
            isOnline={isOnline}
            onSaved={handlePromptSaved}
          />
        )}

        {/* Structured Overview Body (Lead Description + Clean 2-Column UseCases & Features) */}
        {hasOverviewBody && (
          <div className="border-t border-border px-5 py-5 sm:px-6 sm:py-6 space-y-5">
            {(detail.tagline || detail.description) && (
              <div className="space-y-1.5">
                {detail.tagline && (
                  <p className="text-[14.5px] font-medium leading-snug text-foreground">
                    {detail.tagline}
                  </p>
                )}
                {detail.description && (
                  <p className="text-[13.5px] leading-[1.7] text-foreground/85 whitespace-pre-line">
                    {detail.description}
                  </p>
                )}
              </div>
            )}

            {(detail.useCases.length > 0 || detail.features.length > 0) && (
              <div
                className={cn(
                  "grid grid-cols-1 gap-5 pt-1",
                  detail.useCases.length > 0 && detail.features.length > 0
                    ? "md:grid-cols-2 md:gap-7"
                    : ""
                )}
              >
                {detail.useCases.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="text-[12px] font-semibold tracking-[0.01em] text-muted-foreground">
                      使用场景
                    </h2>
                    <ul className="space-y-2">
                      {detail.useCases.map((uc, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-[13px] leading-[1.6] text-foreground/90"
                        >
                          <span
                            aria-hidden="true"
                            className="font-mono text-[11px] leading-[1.85] text-[var(--brand)] shrink-0 tabular-nums"
                          >
                            {String(idx + 1).padStart(2, "0")}
                          </span>
                          <span>{uc}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {detail.features.length > 0 && (
                  <div className="space-y-2">
                    <h2 className="text-[12px] font-semibold tracking-[0.01em] text-muted-foreground">
                      特点
                    </h2>
                    <ul className="space-y-2">
                      {detail.features.map((feat, idx) => (
                        <li
                          key={idx}
                          className="flex items-start gap-2.5 text-[13px] leading-[1.6] text-foreground/90"
                        >
                          <span
                            aria-hidden="true"
                            className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-foreground/40"
                          />
                          <span>{feat}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </article>

      {/* Offline uncached detail notice */}
      {!isOnline && !hasFullDetail && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-[9px] border border-border bg-[var(--surface-well)]/75 px-3.5 py-2.5 text-[12.5px] text-muted-foreground"
        >
          <CloudOff className="h-4 w-4 shrink-0" />
          <span>离线中，仅显示本地摘要。</span>
        </div>
      )}

      {/* Community Feedback (rendered when backed by samples, quotes, or source error) */}
      {showCommunitySection && <CommunityReviewSection community={community} />}

      {/* Extended Archive as plain definitions (only rendered when backed by verified data) */}
      {hasArchiveFields && (
        <section
          aria-labelledby="section-archive"
          className="field-plate rounded-[11px] p-4 sm:p-6 space-y-4"
        >
          <FieldSectionHeader id="section-archive" title="深度档案" />

          <dl className="divide-y divide-border/70">
            {detail.mechanism && (
              <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                  核心机制
                </dt>
                <dd className="text-[13px] leading-[1.65] text-foreground/90">
                  {detail.mechanism}
                </dd>
              </div>
            )}

            {detail.roadmap && detail.roadmap.length > 0 && (
              <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1.5 sm:space-y-0">
                <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                  路线图
                </dt>
                <dd>
                  <ul className="divide-y divide-border/60">
                    {detail.roadmap.map((item, idx) => {
                      const statusInfo =
                        ROADMAP_STATUS_LABELS[item.status.toLowerCase()] ?? {
                          label: item.status,
                          toneClass: "text-muted-foreground",
                        };
                      return (
                        <li
                          key={idx}
                          className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 first:pt-0 last:pb-0 text-[13px]"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <span className="font-medium text-foreground">{item.title}</span>
                            {item.detail && (
                              <p className="text-[12px] leading-relaxed text-muted-foreground">
                                {item.detail}
                              </p>
                            )}
                          </div>
                          <span
                            className={cn(
                              "shrink-0 font-mono text-[11.5px] font-medium",
                              statusInfo.toneClass
                            )}
                          >
                            {statusInfo.label}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </dd>
              </div>
            )}

            {detail.maker && (
              <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                  团队
                </dt>
                <dd className="space-y-0.5">
                  <div className="text-[13px] font-medium text-foreground">
                    {detail.maker.url ? (
                      <a
                        href={detail.maker.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="touch-hit inline-flex items-center gap-1 underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
                      >
                        <span>{detail.maker.name ?? "官方团队"}</span>
                        <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-60" />
                      </a>
                    ) : (
                      detail.maker.name ?? "—"
                    )}
                  </div>
                  {detail.maker.summary && (
                    <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                      {detail.maker.summary}
                    </p>
                  )}
                </dd>
              </div>
            )}

            {detail.pricing && (
              <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                  定价
                </dt>
                <dd className="space-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[13px] font-medium text-foreground">
                    <span>{detail.pricing.model ?? "公开定价"}</span>
                    {detail.pricing.url && (
                      <a
                        href={detail.pricing.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="touch-hit inline-flex items-center gap-0.5 text-[12px] font-normal text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
                      >
                        <span>定价页</span>
                        <ExternalLink aria-hidden="true" className="h-2.5 w-2.5 opacity-70" />
                      </a>
                    )}
                  </div>
                  {detail.pricing.summary && (
                    <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                      {detail.pricing.summary}
                    </p>
                  )}
                </dd>
              </div>
            )}

            {detail.popularity?.githubStars && (
              <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                  GitHub Stars
                </dt>
                <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <span className="font-mono text-[15px] font-semibold tabular-nums text-foreground">
                    {detail.popularity.githubStars.count.toLocaleString("zh-CN")}
                  </span>
                  {detail.popularity.githubStars.sampledAt && (
                    <span className="font-mono text-[11.5px] text-muted-foreground">
                      · {formatZhDate(detail.popularity.githubStars.sampledAt)}
                    </span>
                  )}
                </dd>
              </div>
            )}
          </dl>
        </section>
      )}

      {/* Monthly Website Traffic Time-Series Chart (only when backed by measured data) */}
      {showTrafficSection && <ToolTrafficSection traffic={detail.traffic} />}

      {/* Personal Notes (ordinary notes stay accessible; collapsed by default when empty on X prompt pages) */}
      {/* Keep the inline footprint while the sheet owns the notes editor. */}
      {noteSheetOpen && canWriteNote ? (
        <div aria-hidden="true" style={{ height: noteSheetPlaceholderHeight.current }} />
      ) : user && canWriteNote ? (
        isPrompt && notes.length === 0 && !promptNotesOpen ? (
          <div className="field-plate flex items-center justify-between gap-3 rounded-[11px] px-4 py-3 sm:px-6">
            <div className="min-w-0">
              <span className="font-editorial text-[16px] font-medium text-foreground">
                个人笔记
              </span>
              <span className="ml-2 text-[12px] text-muted-foreground">
                可选记录使用备注
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setPromptNotesOpen(true)}
              className="shrink-0 text-[12px]"
            >
              <span>展开笔记</span>
              <ChevronRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : (
          <div ref={inlineNotesRef}>
            <ToolNotesSection
              key={`${user.id}:${detail.id}:${accountEpoch}`}
              userId={user.id}
              accountEpoch={accountEpoch}
              toolId={detail.id}
              isOnline={isOnline}
              notes={notes}
              onNotesChange={setNotes}
            />
          </div>
        )
      ) : (
        <section className="field-plate rounded-[11px] p-4 sm:p-6 space-y-2.5">
          <FieldSectionHeader title="个人笔记" />
          <p className="text-[12.5px] text-muted-foreground">联网后查看与编辑。</p>
        </section>
      )}

      {/* Recent Product Updates — kept last per user preference; preserves ?event= anchor */}
      {!isPrompt && showTimelineSection && (
        <section
          aria-labelledby="section-timeline"
          className="field-plate rounded-[11px] p-4 sm:p-6 space-y-3"
        >
          <FieldSectionHeader
            id="section-timeline"
            title="最近动态"
            count={events.length > 0 ? events.length : undefined}
          />

          {staleSources.length > 0 && (
            <div
              role="status"
              data-role="alert-box"
              className="rounded-[8px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3 py-2 text-[12px] text-[var(--warning)]"
            >
              部分来源暂时失联
              {staleSources[0].lastCheckedAt
                ? ` · ${formatZhDateTime(staleSources[0].lastCheckedAt)}`
                : ""}
            </div>
          )}

          {!isOnline && !hasFullDetail ? (
            <p className="text-[12.5px] text-muted-foreground">联网后查看。</p>
          ) : events.length > 0 ? (
            <div className="divide-y divide-border/75 -mx-2">
              {events.map((ev) => (
                <ProductEventRow
                  key={ev.id}
                  event={ev}
                  variant="detail"
                  highlighted={focusEventId === ev.id}
                />
              ))}
            </div>
          ) : (
            <p className="text-[12.5px] text-muted-foreground">暂无更新记录。</p>
          )}
        </section>
      )}

      {/* Compact Sparse Status Footer — distinguishes pending vs missing without empty boxes */}
      {!isPrompt && (pendingFooterItems.length > 0 || missingFooterItems.length > 0) && (
        <footer
          aria-label="其余栏目状态"
          className="px-1 pt-0.5 space-y-1 text-[12px]"
        >
          {pendingFooterItems.length > 0 && (
            <p className="flex items-start gap-2 text-foreground/75 leading-relaxed">
              <span
                aria-hidden="true"
                className="mt-[6px] inline-block h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--brand)]"
              />
              <span>
                <span className="font-medium text-[var(--brand-ink)]">待采集：</span>
                {pendingFooterItems.join(" · ")}
              </span>
            </p>
          )}
          {missingFooterItems.length > 0 && (
            <p className="text-muted-foreground leading-relaxed">
              {missingFooterItems.join(" · ")}
            </p>
          )}
        </footer>
      )}
    </div>
  );
}
