"use client";

import * as React from "react";
import { AnimatedHeight } from "@/components/ui/animated-height";
import { StateButton } from "@/components/ui/state-button";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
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
import { ImportToast, type ImportToastData } from "@/components/import-toast";
import { LibraryShareDialog } from "@/components/library-share-dialog";
import { PillSearchBar, type InventoryScope } from "@/components/pill-search-bar";
import { PixelEmptyShelf } from "@/components/pixel-art";
import { BayerDitherStrip, DitherPlateArt } from "@/components/dither-primitives";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { ToolCard, ToolGridLoading } from "@/components/tool-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DEFAULT_BULK_CONCURRENCY, runBoundedImport } from "@/lib/api/bulk-import";
import {
  ApiError,
  enrichmentRetryMessage,
  fetchSession,
  fetchToolDetail,
  formatActionError,
  isAccountMismatchError,
  isUnauthorizedError,
  retryToolEnrichment,
} from "@/lib/api/client";
import { accountGuard, isAccountScopeError } from "@/lib/offline/account-guard";
import { listNoteDrafts } from "@/lib/offline/db";
import {
  classifyClipboardPaste,
  executePasteImport,
  executePasteUndo,
  formatImportToast,
  formatUndoToast,
  timestampsMatch,
  type PasteImportPlan,
  type SavedToolUndoCheck,
  type UndoableImportItem,
} from "@/lib/paste-import";
import { catalogUrlKey, isUrlEntry, libraryEmptyState } from "@/lib/library-view";
import { PROMPT_CATEGORIES, type PromptCategory } from "@/lib/prompts";
import { buildSearchIndex, searchIndexedTools } from "@/lib/search";
import { deriveLibraryCapacity } from "@/lib/share-ui";
import type { ToolSummary } from "@/lib/types";
import { analyzeInput, type BulkParsedItem } from "@/lib/url-parser";
import { cn } from "@/lib/utils";
import { VirtuosoGrid } from "react-virtuoso";

import { trafficScore, trafficSortLabels, type TrafficSort } from "@/lib/traffic";


interface BulkItemRuntimeState {
  status: "idle" | "submitting" | "done" | "offline" | "error";
  error?: string;
  toolId?: string;
}

export function HomeWorkspace() {
  const router = useRouter();
  const {
    user,
    saveLimit,
    accountEpoch,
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
    syncAllPendingImports,
  } = useToolbox();

  const inputRef = React.useRef<HTMLTextAreaElement>(null);
  const bulkRunIdRef = React.useRef<number>(0);
  const bulkSubmittingRef = React.useRef<boolean>(false);
  const pasteOpSeqRef = React.useRef<number>(0);
  const latestPasteOpIdRef = React.useRef<string | null>(null);
  const undoingRef = React.useRef<boolean>(false);

  const [sort, setSort] = React.useState<TrafficSort | "default">("default");
  const [scope, setScope] = React.useState<InventoryScope>("all");
  const [promptCategory, setPromptCategory] = React.useState<PromptCategory | null>(null);
  const [bulkModeHint, setBulkModeHint] = React.useState(false);
  const [singleSubmitting, setSingleSubmitting] = React.useState(false);
  const [pasteImporting, setPasteImporting] = React.useState(false);
  const [singleFeedback, setSingleFeedback] = React.useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [importToast, setImportToast] = React.useState<ImportToastData | null>(null);
  const [clipboardText, setClipboardText] = React.useState<string | null>(null);
  // Where the paste-import flow is shown: under the search bar when the paste landed
  // there, or as a bottom toast when the user pasted with nothing focused.
  const [pasteSurface, setPasteSurfaceState] = React.useState<"inline" | "toast">("toast");
  const pasteSurfaceRef = React.useRef<"inline" | "toast">("toast");
  const setPasteSurface = React.useCallback((surface: "inline" | "toast") => {
    pasteSurfaceRef.current = surface;
    setPasteSurfaceState(surface);
  }, []);
  const [undoContext, setUndoContext] = React.useState<{
    operationId: string;
    userId: string;
    epoch: number;
    undoItems: UndoableImportItem[];
  } | null>(null);
  const [undoing, setUndoing] = React.useState(false);

  const [bulkSubmitting, setBulkSubmitting] = React.useState(false);
  // Item ids of the most recent bulk run, used only to draw a determinate progress meter
  const [bulkRunItemIds, setBulkRunItemIds] = React.useState<string[]>([]);
  const [bulkStates, setBulkStates] = React.useState<
    Record<string, BulkItemRuntimeState>
  >({});
  const [retryingToolIds, setRetryingToolIds] = React.useState<Record<string, boolean>>({});
  const [retryingCatalog, setRetryingCatalog] = React.useState(false);

  // Clear ephemeral per-account UI state immediately on sign-out or account switch
  React.useEffect(() => {
    bulkRunIdRef.current += 1;
    bulkSubmittingRef.current = false;
    latestPasteOpIdRef.current = null;
    undoingRef.current = false;
    setBulkStates({});
    setBulkRunItemIds([]);
    setBulkSubmitting(false);
    setSingleSubmitting(false);
    setPasteImporting(false);
    setSingleFeedback(null);
    setImportToast(null);
    setClipboardText(null);
    setPasteSurface("toast");
    setUndoContext(null);
    setUndoing(false);
    setBulkModeHint(false);
    setScope("all");
    setPromptCategory(null);
    setSort("default");
    setRetryingToolIds({});
    setRetryingCatalog(false);
  }, [user?.id, accountEpoch, setPasteSurface]);

  // Auto-focus search input on load (PRD 37) and restore scroll position when returning
  React.useEffect(() => {
    const savedY = consumeHomeScrollY();
    if (savedY > 0) {
      // The virtualized grid reaches its full height only after it measures a card,
      // so retry for a few frames until the page is tall enough to land on savedY.
      let frames = 0;
      let raf = 0;
      const attempt = () => {
        window.scrollTo({ top: savedY, behavior: "instant" as ScrollBehavior });
        if (Math.abs(window.scrollY - savedY) > 2 && ++frames < 30) {
          raf = requestAnimationFrame(attempt);
        }
      };
      raf = requestAnimationFrame(attempt);
      return () => cancelAnimationFrame(raf);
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

  // Build canonical URL maps for instant duplicate / existing detection
  const existingByCanonical = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const tool of tools) {
      if (tool.canonicalUrl) {
        map.set(catalogUrlKey(tool.canonicalUrl), { id: tool.id, name: tool.name });
      }
    }
    return map;
  }, [tools]);

  const existingSavedByCanonical = React.useMemo(() => {
    const map = new Map<string, { id: string; name: string }>();
    for (const tool of tools) {
      if (!tool.offlinePending && tool.canonicalUrl) {
        map.set(catalogUrlKey(tool.canonicalUrl), { id: tool.id, name: tool.name });
      }
    }
    return map;
  }, [tools]);

  const existingPendingByCanonical = React.useMemo(() => {
    const map = new Map<string, { canonicalUrl: string; domain: string; rawUrl: string }>();
    for (const item of pendingImports) {
      if (item.canonicalUrl) {
        map.set(item.canonicalUrl, {
          canonicalUrl: item.canonicalUrl,
          domain: item.domain,
          rawUrl: item.rawUrl,
        });
      }
    }
    return map;
  }, [pendingImports]);

  const toolsRef = React.useRef<ToolSummary[]>(tools);
  toolsRef.current = tools;

  const analysis = React.useMemo(
    () => analyzeInput(homeQuery, existingByCanonical),
    [homeQuery, existingByCanonical]
  );

  // Reset bulk runtime state when raw input changes
  React.useEffect(() => {
    bulkRunIdRef.current += 1;
    setBulkStates({});
    setBulkRunItemIds([]);
  }, [homeQuery]);

  const failedCount = React.useMemo(
    () => tools.filter((t) => t.enrichmentStatus === "failed").length,
    [tools]
  );

  const promptCount = React.useMemo(
    () => tools.filter((t) => Boolean(t.prompt)).length,
    [tools]
  );

  const promptCategoryCounts = React.useMemo(() => {
    const counts: Partial<Record<PromptCategory, number>> = {};
    for (const t of tools) {
      if (t.prompt) {
        counts[t.prompt.category] = (counts[t.prompt.category] ?? 0) + 1;
      }
    }
    return counts;
  }, [tools]);

  const activeCategoryLabel = React.useMemo(
    () =>
      promptCategory
        ? PROMPT_CATEGORIES.find((c) => c.id === promptCategory)?.label ?? null
        : null,
    [promptCategory]
  );

  const savedToolCount = React.useMemo(
    () => tools.filter((t) => !t.offlinePending).length,
    [tools]
  );

  const capacity = React.useMemo(
    () => deriveLibraryCapacity(saveLimit, savedToolCount),
    [saveLimit, savedToolCount]
  );

  // Apply scope filter before indexing
  const scopedTools = React.useMemo(() => {
    if (scope === "failed") return tools.filter(t => t.enrichmentStatus === "failed");
    if (scope === "prompts") return tools.filter(t => Boolean(t.prompt));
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

  const urlEntry = (bulkModeHint && analysis.mode === "empty") || isUrlEntry(analysis.mode);
  const filteredTools = React.useMemo(
    () => {
      const ranked = searchIndexedTools(searchIndex, urlEntry ? "" : homeQuery);
      const hits = promptCategory
        ? ranked.filter((t) => t.prompt?.category === promptCategory)
        : ranked;
      if (sort === "default") return hits;
      const now = new Date();
      return hits.map(tool => ({tool, score: trafficScore(tool.traffic, sort, now)}))
        .sort((a, b) => b.score - a.score).map(item => item.tool);
    },
    [urlEntry, searchIndex, homeQuery, promptCategory, sort]
  );
  const emptyState = urlEntry
    ? null
    : libraryEmptyState(analysis.mode, tools.length, Boolean(syncMeta?.lastSyncedAt));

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
            text: "已离线暂存，联网后同步。",
          });
        } else {
          setSingleFeedback({
            tone: "ok",
            text: res.created
              ? "已添加到 Toolbox，正在后台补全资料与截图。"
              : "已在工具库中。",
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
          text: formatActionError(err, "添加失败，请重试。"),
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
        error: formatActionError(err, "写入失败，请重试。"),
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
    setBulkRunItemIds(targets.map((item) => item.id));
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
    const inlineNotice = pasteSurface === "inline" && (importToast ?? clipboardToast);
    if (e.key === "Escape" && inlineNotice && !homeQuery) {
      dismissPasteToast();
      return;
    }
    // A pending inline offer with an empty box: Enter confirms it, like the 收藏 button
    if (e.key === "Enter" && !e.shiftKey && !homeQuery && pasteSurface === "inline" && clipboardPlan && !importToast) {
      e.preventDefault();
      confirmClipboardImport();
      return;
    }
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

  const handleDismissImportToast = React.useCallback(() => {
    setImportToast(null);
    setUndoContext(null);
  }, []);

  const startPasteImport = React.useCallback(
    (classification: PasteImportPlan) => {
      if (!user || classification.targets.length === 0) return;

      let scope;
      try {
        scope = accountGuard.captureScope(user.id, accountEpoch);
      } catch {
        return;
      }

      setClipboardText(null);
      setBulkModeHint(false);
      setSingleFeedback(null);

      pasteOpSeqRef.current += 1;
      const operationId = `paste-${pasteOpSeqRef.current}`;
      latestPasteOpIdRef.current = operationId;

      const onlineNow = navigator.onLine;
      setPasteImporting(true);
      setUndoContext(null);
      setImportToast({
        id: `${operationId}-busy`,
        tone: "info",
        text: onlineNow
          ? classification.targets.length === 1
            ? "正在添加到 Toolbox…"
            : `正在添加 ${classification.targets.length} 个工具…`
          : classification.targets.length === 1
            ? "正在暂存待同步…"
            : `正在暂存 ${classification.targets.length} 个工具…`,
        canUndo: false,
        busy: true,
        progress:
          classification.targets.length > 1
            ? { done: 0, total: classification.targets.length }
            : undefined,
      });

      // Visual-only progress: count each settled add so the toast meter advances in place.
      const progressTotal = classification.targets.length;
      const busyToastId = `${operationId}-busy`;
      let progressDone = 0;

      void (async () => {
        try {
          const summary = await executePasteImport(
            classification,
            {
              operationId,
              userId: scope.accountId,
              epoch: scope.epoch,
              signal: scope.signal,
            },
            {
              isScopeCurrent: (uid, ep) => accountGuard.isCurrent(uid, ep),
              addToolByUrl: async (rawUrl, opts) => {
                try {
                  return await addToolByUrl(rawUrl, opts);
                } finally {
                  progressDone += 1;
                  if (
                    progressTotal > 1 &&
                    latestPasteOpIdRef.current === operationId &&
                    accountGuard.isCurrent(scope.accountId, scope.epoch)
                  ) {
                    const done = Math.min(progressDone, progressTotal);
                    setImportToast((prev) =>
                      prev && prev.id === busyToastId
                        ? { ...prev, progress: { done, total: progressTotal } }
                        : prev
                    );
                  }
                }
              },
              concurrency: DEFAULT_BULK_CONCURRENCY,
            }
          );

          if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) {
            return;
          }
          if (latestPasteOpIdRef.current !== operationId) {
            return;
          }

          const formatted = formatImportToast(summary);
          setImportToast({
            id: `${operationId}-done`,
            tone: formatted.tone,
            text: formatted.text,
            detail: formatted.detail,
            canUndo: formatted.canUndo,
            undoLabel: formatted.undoLabel,
          });
          setUndoContext(
            summary.undoItems.length > 0
              ? {
                  operationId,
                  userId: scope.accountId,
                  epoch: scope.epoch,
                  undoItems: summary.undoItems,
                }
              : null
          );
          if (pasteSurfaceRef.current === "inline") inputRef.current?.focus();
        } finally {
          if (latestPasteOpIdRef.current === operationId) {
            setPasteImporting(false);
          }
        }
      })();
    },
    [user, accountEpoch, addToolByUrl]
  );

  const classifyClipboard = React.useCallback(
    (pastedText: string) => classifyClipboardPaste({
      pastedText,
      currentValue: "",
      selectionStart: 0,
      selectionEnd: 0,
      existingSavedByCanonical,
      existingPendingByCanonical,
    }),
    [existingSavedByCanonical, existingPendingByCanonical]
  );

  const clipboardPlan = React.useMemo(() => {
    if (!clipboardText) return null;
    const plan = classifyClipboard(clipboardText);
    return plan.kind === "import" && plan.targets.length ? plan : null;
  }, [classifyClipboard, clipboardText]);

  const clipboardToast = React.useMemo<ImportToastData | null>(() => {
    if (!clipboardPlan) return null;
    const count = clipboardPlan.targets.length;
    const inline = pasteSurface === "inline";
    return {
      id: "clipboard-offer",
      tone: "info",
      text: inline
        ? count === 1 ? "收藏粘贴的网址？" : `收藏粘贴的 ${count} 个网址？`
        : count === 1 ? "导入剪贴板中的网址？" : `导入剪贴板中的 ${count} 个网址？`,
      detail: count === 1 ? clipboardPlan.targets[0].canonicalUrl : undefined,
      actionLabel: "导入",
      canUndo: false,
    };
  }, [clipboardPlan, pasteSurface]);

  const handleInputPaste = (event: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!user || pasteImporting || undoing) return;
    const pastedText = event.clipboardData.getData("text/plain");
    const plan = classifyClipboardPaste({
      pastedText,
      currentValue: homeQuery,
      selectionStart: event.currentTarget.selectionStart,
      selectionEnd: event.currentTarget.selectionEnd,
      existingSavedByCanonical,
      existingPendingByCanonical,
    });
    if (plan.kind !== "import") return;

    event.preventDefault();
    if (!plan.targets.length || location.hash.startsWith("#receive=")) return;
    handleDismissImportToast();
    setPasteSurface("inline");
    setClipboardText(pastedText);
  };

  // Paste with no field focused (e.g. Cmd+V right after landing on the page):
  // there is no input to anchor to, so the offer surfaces as a bottom toast.
  const globalPasteRef = React.useRef<(event: ClipboardEvent) => void>(() => {});
  globalPasteRef.current = (event: ClipboardEvent) => {
    if (event.defaultPrevented || !user || pasteImporting || undoing) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }
    if (location.hash.startsWith("#receive=")) return;
    const pastedText = event.clipboardData?.getData("text/plain") ?? "";
    const plan = classifyClipboard(pastedText);
    if (plan.kind !== "import" || !plan.targets.length) return;
    event.preventDefault();
    handleDismissImportToast();
    setPasteSurface("toast");
    setClipboardText(pastedText);
  };
  React.useEffect(() => {
    const onPaste = (event: ClipboardEvent) => globalPasteRef.current(event);
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  }, []);

  const confirmClipboardImport = () => {
    if (clipboardPlan && !pasteImporting && !undoing && !location.hash.startsWith("#receive=")) {
      startPasteImport(clipboardPlan);
    }
  };

  const dismissPasteToast = React.useCallback(() => {
    if (importToast) handleDismissImportToast();
    else setClipboardText(null);
  }, [handleDismissImportToast, importToast]);

  const handleUndoPasteImport = React.useCallback(async () => {
    if (!undoContext || undoingRef.current) return;

    const currentUndo = undoContext;
    if (!accountGuard.isCurrent(currentUndo.userId, currentUndo.epoch)) {
      setUndoContext(null);
      setImportToast({
        id: `${currentUndo.operationId}-mismatch`,
        tone: "warning",
        text: "当前登录账号已变更，已取消撤销操作",
        canUndo: false,
      });
      return;
    }

    let scope;
    try {
      scope = accountGuard.captureScope(currentUndo.userId, currentUndo.epoch);
    } catch {
      setUndoContext(null);
      return;
    }

    undoingRef.current = true;
    setUndoing(true);

    try {
      const undoResult = await executePasteUndo(
        {
          operationId: currentUndo.operationId,
          userId: scope.accountId,
          epoch: scope.epoch,
          signal: scope.signal,
          undoItems: currentUndo.undoItems,
        },
        {
          isScopeCurrent: (uid, ep) => accountGuard.isCurrent(uid, ep),
          isOnline: () =>
            typeof navigator !== "undefined" ? navigator.onLine : isOnline,
          verifyServerSession: async (signal) => {
            const session = await fetchSession({ signal });
            return session.owner;
          },
          awaitPendingSyncSettlement: (uid, canonicalUrl, expectedQueuedAt) =>
            resolvePendingSyncForUndo(uid, canonicalUrl, expectedQueuedAt),
          removePendingImport: (uid, canonicalUrl, ep, expectedQueuedAt) =>
            removePendingImport(canonicalUrl, {
              userId: uid,
              epoch: ep,
              expectedCreatedAt: expectedQueuedAt,
            }),
          verifySavedToolSafeToUndo: async (
            uid,
            toolId,
            ep,
            expectedSavedAt,
            signal
          ): Promise<SavedToolUndoCheck> => {
            // 1. Protect local unsaved note drafts
            const localDrafts = await listNoteDrafts(uid, toolId).catch(() => []);
            if (!accountGuard.isCurrent(uid, ep) || signal?.aborted) {
              return { safe: false, reason: "account_mismatch" };
            }
            if (localDrafts.length > 0) {
              return { safe: false, reason: "notes" };
            }

            // 2. Fast local check for re-added bookmark (newer collectedAt)
            const localTool = toolsRef.current.find(
              (t) => !t.offlinePending && t.id === toolId
            );
            if (localTool && !timestampsMatch(localTool.collectedAt, expectedSavedAt)) {
              return { safe: false, reason: "readded" };
            }

            // 3. Authoritative server check: existence, ownership, notes, and savedAt match
            try {
              const detail = await fetchToolDetail(toolId, {
                accountId: uid,
                epoch: ep,
                signal,
              });
              if (!accountGuard.isCurrent(uid, ep) || signal?.aborted) {
                return { safe: false, reason: "account_mismatch" };
              }
              if (detail.notes.length > 0) {
                return { safe: false, reason: "notes" };
              }
              if (!timestampsMatch(detail.tool.collectedAt, expectedSavedAt)) {
                return { safe: false, reason: "readded" };
              }
              return { safe: true };
            } catch (err) {
              if (err instanceof ApiError && err.status === 404) {
                return { safe: false, reason: "not_found" };
              }
              if (
                isAccountScopeError(err) ||
                isAccountMismatchError(err) ||
                isUnauthorizedError(err) ||
                signal?.aborted ||
                !accountGuard.isCurrent(uid, ep)
              ) {
                return { safe: false, reason: "account_mismatch" };
              }
              if (!(err instanceof ApiError)) {
                return { safe: false, reason: "network_error" };
              }
              return {
                safe: false,
                reason: "error",
                error: err.message,
              };
            }
          },
          deleteSavedTool: (uid, toolId, ep, signal) =>
            removeSavedTool(uid, toolId, ep, signal),
        }
      );

      if (undoResult.accountMismatch) {
        setUndoContext(null);
        void reconcileSession();
        if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
          const formatted = formatUndoToast(undoResult);
          setImportToast({
            id: `${currentUndo.operationId}-undo-mismatch-${Date.now()}`,
            tone: formatted.tone,
            text: formatted.text,
            detail: formatted.detail,
            canUndo: false,
          });
        }
        return;
      }

      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        return;
      }

      const formatted = formatUndoToast(undoResult);
      setImportToast({
        id: `${currentUndo.operationId}-undo-${Date.now()}`,
        tone: formatted.tone,
        text: formatted.text,
        detail: formatted.detail,
        canUndo: formatted.canUndo,
        undoLabel: formatted.undoLabel,
      });
      setUndoContext(
        undoResult.remainingUndoItems.length > 0
          ? {
              operationId: currentUndo.operationId,
              userId: scope.accountId,
              epoch: scope.epoch,
              undoItems: undoResult.remainingUndoItems,
            }
          : null
      );
      if (pasteSurfaceRef.current === "inline") inputRef.current?.focus();
    } finally {
      undoingRef.current = false;
      setUndoing(false);
    }
  }, [
    undoContext,
    isOnline,
    resolvePendingSyncForUndo,
    removePendingImport,
    removeSavedTool,
    reconcileSession,
  ]);

  // Re-saving the URL is a no-op for an existing bookmark, so the retry asks the
  // server to make the failed enrichment job due again and reports the outcome.
  const handleRetryEnrichment = async (tool: ToolSummary) => {
    if (!isOnline || !user || retryingToolIds[tool.id]) return;
    let scope;
    try {
      scope = accountGuard.captureScope(user.id, accountEpoch);
    } catch {
      return;
    }
    setRetryingToolIds(prev => ({ ...prev, [tool.id]: true }));
    setSingleFeedback(null);
    try {
      const result = await retryToolEnrichment(tool.id, {
        accountId: scope.accountId,
        epoch: scope.epoch,
        signal: scope.signal,
      });
      if (!accountGuard.isCurrent(scope.accountId, scope.epoch)) return;
      setSingleFeedback({
        tone: result.state === "queued" || result.state === "inactive" ? "ok" : "error",
        text: `${tool.name}：${enrichmentRetryMessage(result)}`,
      });
      await refreshCatalog();
    } catch (err) {
      if (
        isAccountScopeError(err) ||
        isAccountMismatchError(err) ||
        isUnauthorizedError(err) ||
        !accountGuard.isCurrent(scope.accountId, scope.epoch)
      ) {
        return;
      }
      setSingleFeedback({
        tone: "error",
        text: formatActionError(err, "重试失败，请检查网络后再试。"),
      });
    } finally {
      if (accountGuard.isCurrent(scope.accountId, scope.epoch)) {
        setRetryingToolIds((prev) => {
          const next = { ...prev };
          delete next[tool.id];
          return next;
        });
      }
    }
  };

  const handleRetryCatalogLoad = async () => {
    if (!isOnline || retryingCatalog) return;
    setRetryingCatalog(true);
    try {
      await refreshCatalog();
    } finally {
      setRetryingCatalog(false);
    }
  };

  const remainingBulkNewCount = analysis.bulk
    ? analysis.bulk.items.filter(
        (item) =>
          item.category === "new" &&
          bulkStates[item.id]?.status !== "done" &&
          bulkStates[item.id]?.status !== "offline"
      ).length
    : 0;

  const bulkRunSettled = bulkRunItemIds.filter((id) => {
    const status = bulkStates[id]?.status;
    return Boolean(status) && status !== "submitting";
  }).length;
  const showBulkProgress =
    analysis.mode === "bulk-url" &&
    bulkRunItemIds.length > 1 &&
    (bulkSubmitting || bulkRunSettled > 0);

  return (
    <div className="space-y-5">
      <div>
      {/* Library title plate — same plate / editorial title / primary action as the sign-in page */}
      <section
        aria-labelledby="library-title"
        className="field-plate overflow-hidden rounded-[12px] lg:grid lg:grid-cols-[minmax(0,248px)_minmax(0,1fr)]"
      >
        <DitherPlateArt
          seed="toolbox-library"
          cols={112}
          rows={14}
          framed={false}
          className="h-[52px] sm:h-[64px] w-full border-b border-border lg:hidden"
        />
        <div className="relative hidden lg:block border-r border-border">
          <DitherPlateArt seed="toolbox-library" className="absolute inset-0 h-full w-full" />
        </div>
        <div className="flex min-w-0 flex-col gap-3.5 p-4 sm:gap-4 sm:p-6 lg:px-8 lg:py-7">
          <div className="flex items-center justify-between gap-3 sm:items-start">
            <div className="min-w-0 flex-1 space-y-2.5">
              <h1
                id="library-title"
                className="font-editorial text-[24px] sm:text-[34px] font-medium leading-[1.06] tracking-[-0.025em] text-foreground"
              >
                工具库
              </h1>
              <BayerDitherStrip
                cols={52}
                rows={3}
                direction="ltr"
                className="hidden h-[5px] max-w-[300px] sm:block"
              />
            </div>
            {user && (
              <div className="shrink-0 sm:pt-1">
                <LibraryShareDialog
                  key={user.id + ":" + accountEpoch}
                  userId={user.id}
                  accountEpoch={accountEpoch}
                  isOnline={isOnline}
                />
              </div>
            )}
          </div>
          {/* Composer search + Single/Bulk URL Import */}
          <div className="space-y-3.5 [&>*]:mx-0">
        <PillSearchBar
          inputRef={inputRef}
          value={homeQuery}
          onChange={(value) => {
            setSingleFeedback(null);
            // Typing means the user moved on from a pending inline paste offer
            if (pasteSurface === "inline" && clipboardText && !importToast) setClipboardText(null);
            setHomeQuery(value);
          }}
          onKeyDown={handleInputKeyDown}
          onPaste={handleInputPaste}
          analysis={analysis}
          bulkModeHint={bulkModeHint}
          onToggleBulkMode={() => setBulkModeHint((prev) => !prev)}
          onSingleUrlAction={handleAddSingleUrl}
          singleSubmitting={singleSubmitting}
          pasteImporting={pasteImporting}
          isOnline={isOnline}
        />

        {/* Prompt category discovery & quick filters */}
        {!urlEntry && (
          <div
            role="group"
            aria-label="提示词分类筛选"
            className="flex max-w-[740px] flex-wrap items-center gap-1.5"
          >
            <span className="mr-0.5 text-[11.5px] font-medium text-muted-foreground">
              提示词分类
            </span>
            {PROMPT_CATEGORIES.map((cat) => {
              const active = promptCategory === cat.id;
              const count = promptCategoryCounts[cat.id] ?? 0;
              return (
                <button
                  key={cat.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    setPromptCategory((prev) => (prev === cat.id ? null : cat.id));
                    if (scope === "top-rated" || scope === "failed") {
                      setScope("all");
                    }
                  }}
                  className={cn(
                    "touch-hit inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11.5px] font-medium transition-colors cursor-pointer",
                    active
                      ? "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand-ink)]"
                      : "border-border/80 bg-[var(--surface-tint)] text-muted-foreground hover:border-foreground/35 hover:text-foreground"
                  )}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      "h-1.5 w-1.5 rounded-[1px] shrink-0 transition-colors",
                      active ? "bg-[var(--brand)]" : "bg-transparent"
                    )}
                  />
                  <span>{cat.label}</span>
                  {count > 0 && (
                    <span
                      className={cn(
                        "font-mono text-[10.5px] tabular-nums",
                        active ? "text-[var(--brand-ink)]/85" : "text-muted-foreground/80"
                      )}
                    >
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
            {promptCategory && (
              <button
                type="button"
                onClick={() => setPromptCategory(null)}
                className="touch-hit inline-flex items-center gap-0.5 rounded-[6px] px-1.5 py-0.5 text-[11.5px] text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground cursor-pointer"
              >
                <X className="h-3 w-3" />
                <span>清除</span>
              </button>
            )}
          </div>
        )}

        {/* Paste-into-search feedback stays attached to the composer */}
        <ImportToast
          placement="inline"
          toast={pasteSurface === "inline" ? importToast ?? clipboardToast : null}
          onAction={confirmClipboardImport}
          undoing={undoing}
          onUndo={() => {
            void handleUndoPasteImport();
          }}
          onDismiss={dismissPasteToast}
        />

        {/* Single URL canonical confirmation bar */}
        {analysis.mode === "single-url" && analysis.singleUrl && (
          <div className="mx-auto flex max-w-[740px] flex-wrap items-center justify-between gap-2 rounded-[10px] bg-[var(--surface-tint)] px-4 py-2.5 text-[12px]">
            <div className="flex items-center gap-2 min-w-0">
              <Badge variant="outline" className="font-mono text-[10.5px]">
                {analysis.singleUrl.existingToolId ? "已收藏" : "识别到网址"}
              </Badge>
              <span className="truncate font-mono text-[12px] text-foreground/90">
                {analysis.singleUrl.parsed.canonicalUrl}
              </span>
            </div>
            <span className="text-[11.5px] text-muted-foreground">
              {analysis.singleUrl.existingToolId
                ? "按 Enter 查看已收藏工具"
                : capacity?.level === "limit"
                  ? `免费账号已达 ${capacity.limit} 个工具上限，请先移除一个工具`
                  : "按 Enter 立即收藏"}
            </span>
          </div>
        )}

        {/* Bulk URL Panel per PRD 39 */}
        {analysis.mode === "bulk-url" && analysis.bulk && (
          <div className="mx-auto max-w-[740px] rounded-[10px] bg-[var(--surface-tint)] p-4 space-y-3">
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

            {showBulkProgress && (
              <div className="motion-pop flex items-center gap-2.5">
                <div
                  role="progressbar"
                  aria-label="批量写入进度"
                  aria-valuemin={0}
                  aria-valuemax={bulkRunItemIds.length}
                  aria-valuenow={bulkRunSettled}
                  className="h-[3px] flex-1 overflow-hidden rounded-full bg-foreground/[0.07]"
                >
                  <div
                    className="progress-fill dither-matrix-brand h-full w-full bg-[var(--brand)]/70"
                    style={{
                      transform: `scaleX(${bulkRunSettled / bulkRunItemIds.length})`,
                    }}
                  />
                </div>
                <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                  {bulkRunSettled}/{bulkRunItemIds.length}
                </span>
              </div>
            )}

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
                        <Badge variant="outline" className="motion-pop">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          写入中
                        </Badge>
                      )}
                      {runtime?.status === "done" && (
                        <Badge variant="positive" className="motion-pop">
                          <Check className="h-3 w-3" />
                          已添加
                        </Badge>
                      )}
                      {runtime?.status === "offline" && (
                        <Badge variant="brand" className="motion-pop">已暂存</Badge>
                      )}
                      {runtime?.status === "error" && (
                        <>
                          <Badge variant="negative" className="motion-pop">失败</Badge>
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
              "fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-[520px] items-center justify-between gap-2 rounded-[8px] border px-3.5 py-2 text-[12.5px]",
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
          </div>
        </div>
      </section>

      {/* Offline Pending Queue Banner */}
      <AnimatedHeight>
      {pendingImports.length > 0 && (
        <section
          aria-label="待同步收藏队列"
          className="mt-5 rounded-[10px] border border-[var(--brand-border)] bg-[var(--brand-soft)] p-4 space-y-2.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--brand-ink)]">
              <CloudOff className="h-4 w-4 shrink-0" />
              <span>
                {pendingImports.length} 条网址待同步
              </span>
            </div>
            {isOnline && (
              <StateButton busy={syncingPending}
                type="button"
                variant="brand"
                size="sm"
                onClick={syncAllPendingImports}
                disabled={syncingPending}
              >
                <RefreshCw
                  className={cn("h-3.5 w-3.5", syncingPending && "animate-spin")}
                />
                <span>全部同步</span>
              </StateButton>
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
      </AnimatedHeight>
      </div>

      {/* Free-account 50-saves limit notice (shown only when free account reaches 50/50) */}
      {capacity?.level === "limit" && (
        <div
          role="status"
          data-testid="free-limit-banner"
          className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-30 mx-auto flex max-w-[520px] items-start gap-2.5 rounded-[10px] border border-[var(--warning-border)] bg-[var(--warning-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--warning)]"
        >
          <AlertCircle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
          <p className="leading-relaxed">
            免费账号收藏已达上限（
            <span className="font-mono font-medium tabular-nums">
              {capacity.used} / {capacity.limit}
            </span>
            ）。移除一个工具后才能继续收藏。
          </p>
        </div>
      )}

      {/* Compact Library Ledger: Scope Tabs + Match Meta + Sort Select + Dither Rule */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <div
              role="group"
              aria-label="工具筛选"
              className="inline-flex items-center gap-0.5 rounded-[8px] border border-border bg-[var(--surface-well)]/85 p-0.5"
            >
              {(
                [
                  { value: "all", label: "全部" },
                  { value: "prompts", label: "提示词" },
                  { value: "top-rated", label: "高口碑" },
                  { value: "failed", label: "补全失败" },
                ] as const
              ).map((option) => {
                const active = scope === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => {
                      setScope(option.value);
                      setPromptCategory(null);
                    }}
                    aria-pressed={active}
                    className={cn(
                      "touch-hit flex items-center gap-1 sm:gap-1.5 whitespace-nowrap rounded-[6px] px-2 sm:px-2.5 py-1 text-[12px] font-medium transition-all cursor-pointer",
                      active
                        ? "bg-card text-foreground border border-border/90 shadow-[0_1px_0_rgba(15,23,38,0.06)]"
                        : "border border-transparent text-muted-foreground hover:text-foreground"
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        "h-1.5 w-1.5 rounded-[1px] shrink-0 transition-colors",
                        active ? "bg-[var(--brand)]" : "bg-transparent"
                      )}
                    />
                    <span>{option.label}</span>
                    {option.value === "prompts" && promptCount > 0 && (
                      <span className="font-mono text-[10.5px] tabular-nums text-muted-foreground">
                        {promptCount}
                      </span>
                    )}
                    {option.value === "failed" && (
                      <span
                        className={cn(
                          "min-w-[4ch] text-right font-mono text-[10.5px] tabular-nums",
                          !failedCount && "invisible",
                          active ? "text-[var(--warning)]" : "text-[var(--warning)]/85"
                        )}
                      >
                        {failedCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

          </div>

          <div className="w-[136px] sm:w-[176px] shrink-0">
            <Select
              value={sort}
              onValueChange={(val) => setSort(val as typeof sort)}
            >
              <SelectTrigger aria-label="工具排序" className="h-8 px-2 sm:px-2.5 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="default">
                  {analysis.mode === "search" ? "按相关性" : "最近收藏"}
                </SelectItem>
                {Object.entries(trafficSortLabels).map(([key, label]) => (
                  <SelectItem key={key} value={key}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="grid min-h-5 grid-cols-[12ch_auto_minmax(0,1fr)] items-center gap-2">
            {!urlEntry && (analysis.mode === "search" || scope !== "all" || promptCategory !== null) && (
              <span className="col-start-1 row-start-1 whitespace-nowrap font-mono text-[11.5px] tabular-nums text-muted-foreground">
                {filteredTools.length} / {tools.length}
              </span>
            )}

            {capacity && capacity.level === "warning" && (
              <Badge variant="warning" className="col-start-2 row-start-1 font-mono tabular-nums">
                已用 {capacity.used} / {capacity.limit}
              </Badge>
            )}

            {!urlEntry && analysis.mode === "search" && filteredTools.length > 0 && (
              <span className="col-start-3 row-start-1 hidden min-w-0 md:inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                <CornerDownLeft className="h-3 w-3 shrink-0" />
                <span className="max-w-[200px] truncate">
                  回车打开「{filteredTools[0].name}」
                </span>
              </span>
            )}
        </div>
      </div>
      {/* Tool Card Grid */}
      {toolsLoading ? (
        <ToolGridLoading />
      ) : filteredTools.length > 0 ? (
        // Window-scrolled virtual grid: only cards near the viewport are in the DOM,
        // so a 5,000-tool library scrolls as smoothly as a 20-tool one.
        <VirtuosoGrid
          useWindowScroll
          initialItemCount={Math.min(6, filteredTools.length)}
          style={{ overflowAnchor: "auto" }}
          data={filteredTools}
          increaseViewportBy={600}
          listClassName="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3"
          computeItemKey={(_index, tool) => tool.id}
          itemContent={(_index, tool) => (
            <ToolCard
              sort={sort}
              tool={tool}
              isOnline={isOnline}
              retrying={Boolean(retryingToolIds[tool.id])}
              onBeforeNavigate={rememberScroll}
              onRetryEnrichment={handleRetryEnrichment}
            />
          )}
        />
      ) : emptyState ? (
        <div className="field-plate flex min-h-[260px] flex-col items-center justify-center rounded-[12px] px-6 py-12 text-center">
          <PixelEmptyShelf className="h-12 w-20 mb-4" />
          {emptyState === "search" || emptyState === "scope" ? (
            <>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                {emptyState === "search"
                  ? activeCategoryLabel
                    ? `在「${activeCategoryLabel}提示词」中未找到「${homeQuery}」`
                    : scope === "all"
                      ? `未找到「${homeQuery}」`
                      : `在「${scope === "prompts" ? "提示词" : scope === "failed" ? "补全失败" : "高口碑"}」中未找到「${homeQuery}」`
                  : activeCategoryLabel
                    ? `暂无「${activeCategoryLabel}」分类的提示词`
                    : scope === "prompts"
                      ? "暂无提示词收藏"
                      : scope === "failed"
                        ? "没有补全失败的工具"
                        : "暂无高口碑工具"}
              </h2>
              {emptyState === "scope" && activeCategoryLabel && (
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  收藏 X 帖子并在详情页将分类设为「{activeCategoryLabel}」后，会显示在这里。
                </p>
              )}
              {emptyState === "scope" && !activeCategoryLabel && scope === "prompts" && (
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  在上方粘贴 X 帖子链接即可收藏并编辑提示词。
                </p>
              )}
              {emptyState === "scope" && !activeCategoryLabel && scope === "top-rated" && (
                <p className="mt-1 text-[12.5px] text-muted-foreground">
                  仅筛选样本充分且好评率 ≥ 60% 的工具。
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                {emptyState === "search" && (scope !== "all" || promptCategory !== null) && (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={() => {
                      setScope("all");
                      setPromptCategory(null);
                      inputRef.current?.focus();
                    }}
                  >
                    在全部工具中搜索
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setHomeQuery("");
                    setScope("all");
                    setPromptCategory(null);
                    inputRef.current?.focus();
                  }}
                >
                  查看全部
                </Button>
              </div>
            </>
          ) : emptyState === "library" ? (
            <>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                工具库为空
              </h2>
              <p className="mt-1 text-[12.5px] text-muted-foreground">
                在上方粘贴官网或仓库网址即可收藏。
              </p>
            </>
          ) : (
            <>
              <h2 className="text-[15px] font-semibold tracking-[-0.015em] text-foreground">
                {isOnline ? "暂时无法加载工具库" : "本机暂无工具库缓存"}
              </h2>
              {!isOnline && (
                <p className="mt-1 text-[12.5px] text-muted-foreground">联网后自动同步。</p>
              )}
              {isOnline && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4"
                  disabled={retryingCatalog || syncMeta?.status === "syncing"}
                  onClick={handleRetryCatalogLoad}
                >
                  <RefreshCw
                    className={cn(
                      "h-3.5 w-3.5",
                      (retryingCatalog || syncMeta?.status === "syncing") && "animate-spin"
                    )}
                  />
                  <span>重试同步</span>
                </Button>
              )}
            </>
          )}
        </div>
      ) : null}

      <ImportToast
        toast={pasteSurface === "toast" ? importToast ?? clipboardToast : null}
        onAction={confirmClipboardImport}
        undoing={undoing}
        onUndo={() => {
          void handleUndoPasteImport();
        }}
        onDismiss={dismissPasteToast}
      />
    </div>
  );
}
