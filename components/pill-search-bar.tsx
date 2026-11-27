"use client";

import * as React from "react";
import {
  Activity,
  ArrowRight,
  CopyPlus,
  FolderHeart,
  LayoutGrid,
  Loader2,
  Plus,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  BULK_EMPTY_MIN_HEIGHT_PX,
  SINGLE_LINE_HEIGHT_PX,
  computeAvailableSingleRowWidth,
  computeCaretScrollTop,
  computeExpandedTextareaHeight,
  computeTextareaMaxHeight,
  effectiveSingleRowActionsWidth,
  resolveSearchBarExpanded,
} from "@/lib/search-bar-layout";
import type { InputAnalysis } from "@/lib/url-parser";
import { cn } from "@/lib/utils";

export type InventoryScope = "all" | "top-rated" | "failed";

interface PillSearchBarProps {
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  value: string;
  onChange: (value: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onPaste?: (e: React.ClipboardEvent<HTMLTextAreaElement>) => void;
  analysis: InputAnalysis;
  scope: InventoryScope;
  onScopeChange: (scope: InventoryScope) => void;
  bulkModeHint: boolean;
  onToggleBulkMode: () => void;
  onNavigateFeed: () => void;
  onSingleUrlAction: () => void;
  singleSubmitting: boolean;
  pasteImporting?: boolean;
  isOnline: boolean;
}

export function PillSearchBar({
  inputRef,
  value,
  onChange,
  onKeyDown,
  onPaste,
  analysis,
  scope,
  onScopeChange,
  bulkModeHint,
  onToggleBulkMode,
  onNavigateFeed,
  onSingleUrlAction,
  singleSubmitting,
  pasteImporting = false,
  isOnline,
}: PillSearchBarProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const gridRef = React.useRef<HTMLDivElement>(null);
  const leftSlotRef = React.useRef<HTMLDivElement>(null);
  const actionsRef = React.useRef<HTMLDivElement>(null);
  const singleLineMirrorRef = React.useRef<HTMLSpanElement>(null);
  const caretMirrorRef = React.useRef<HTMLDivElement>(null);
  const mountedRef = React.useRef(false);
  const isComposingRef = React.useRef(false);
  const peakExpandedActionsWidthRef = React.useRef(0);

  const [engaged, setEngaged] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const expandedRef = React.useRef(expanded);
  expandedRef.current = expanded;

  React.useEffect(() => {
    const id = requestAnimationFrame(() => {
      mountedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const forceMultiline =
    bulkModeHint || analysis.mode === "bulk-url" || value.includes("\n");

  const isExpanded = forceMultiline || (value.length > 0 && expanded);
  const isContracted =
    engaged ||
    value.length > 0 ||
    scope === "top-rated" ||
    bulkModeHint;

  const hasSingleUrlAction =
    analysis.mode === "single-url" && Boolean(analysis.singleUrl);
  const showShortcutHint = !isContracted && !value && !isExpanded;
  const hasRightActions =
    pasteImporting ||
    Boolean(value) ||
    hasSingleUrlAction ||
    showShortcutHint;

  // The reveal stagger exists only while the rail is entering. Once settled, delays drop to 0
  // so press release, hover and re-hide never lag behind the pointer.
  // Derived during render (not in an effect) so the first revealed frame already carries delays.
  const [prevContracted, setPrevContracted] = React.useState(isContracted);
  const [staggering, setStaggering] = React.useState(false);
  if (prevContracted !== isContracted) {
    setPrevContracted(isContracted);
    setStaggering(isContracted);
  }
  React.useEffect(() => {
    if (!staggering) return;
    const timer = window.setTimeout(() => setStaggering(false), 360);
    return () => window.clearTimeout(timer);
  }, [staggering]);

  // Collapse back to wide resting pill when clicking outside and input is empty & default scope
  React.useEffect(() => {
    const handlePointerDown = (event: PointerEvent) => {
      if (!containerRef.current) return;
      if (!containerRef.current.contains(event.target as Node)) {
        if (!value.trim() && scope === "all" && !bulkModeHint) {
          setEngaged(false);
        }
      }
    };
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [value, scope, bulkModeHint]);

  const syncTextareaHeightAndCaret = React.useCallback(
    (targetExpanded: boolean, currentValue: string) => {
      const el = inputRef.current;
      if (!el) return;

      const prevScrollTop = el.scrollTop;
      const maxHeight = computeTextareaMaxHeight(
        window.innerWidth,
        window.innerHeight
      );
      const minHeight =
        bulkModeHint && currentValue.length === 0
          ? BULK_EMPTY_MIN_HEIGHT_PX
          : SINGLE_LINE_HEIGHT_PX;

      if (!targetExpanded) {
        el.style.height = `${SINGLE_LINE_HEIGHT_PX}px`;
        el.style.overflowY = "hidden";
        el.scrollTop = 0;
        return;
      }

      // Measure natural wrapped height while saving previous scrollTop so edits inside
      // capped long text never jump back to the top.
      el.style.height = "0px";
      const naturalScrollHeight = el.scrollHeight;
      const { height, scrollable } = computeExpandedTextareaHeight({
        expanded: true,
        scrollHeight: naturalScrollHeight,
        minHeight,
        maxHeight,
      });

      el.style.height = `${height}px`;
      el.style.overflowY = scrollable ? "auto" : "hidden";

      if (!scrollable) {
        el.scrollTop = 0;
        return;
      }

      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (document.activeElement !== el) {
        el.scrollTop = Math.min(prevScrollTop, maxScroll);
        return;
      }

      const selStart = el.selectionStart ?? currentValue.length;
      const selEnd = el.selectionEnd ?? currentValue.length;
      const atEnd =
        selStart === currentValue.length && selEnd === currentValue.length;

      let caretTop = 0;
      let caretBottom = el.scrollHeight;

      if (!atEnd && caretMirrorRef.current && el.clientWidth > 0) {
        const caretMirror = caretMirrorRef.current;
        caretMirror.style.width = `${el.clientWidth}px`;
        caretMirror.textContent = `${currentValue.slice(0, selEnd)}\u200b`;
        caretBottom = caretMirror.scrollHeight;
        caretTop = Math.max(0, caretBottom - SINGLE_LINE_HEIGHT_PX);
      }

      el.scrollTop = computeCaretScrollTop({
        currentScrollTop: prevScrollTop,
        clientHeight: el.clientHeight,
        scrollHeight: el.scrollHeight,
        caretTop,
        caretBottom,
        atEnd,
      });
    },
    [bulkModeHint, inputRef]
  );

  const measureAndSyncLayout = React.useCallback(() => {
    const gridEl = gridRef.current;
    const textareaEl = inputRef.current;
    const mirrorEl = singleLineMirrorRef.current;
    if (!gridEl || !textareaEl || !mirrorEl) return;

    mirrorEl.textContent = value;
    const measuredTextWidth = mirrorEl.getBoundingClientRect().width;

    const gridStyle = window.getComputedStyle(gridEl);
    const padLeft = Number.parseFloat(gridStyle.paddingLeft) || 0;
    const padRight = Number.parseFloat(gridStyle.paddingRight) || 0;
    const columnGap = Number.parseFloat(gridStyle.columnGap) || 12;
    const contentWidth = Math.max(0, gridEl.clientWidth - padLeft - padRight);
    const leftSlotWidth = leftSlotRef.current?.getBoundingClientRect().width ?? 0;
    const liveActionsWidth = hasRightActions
      ? actionsRef.current?.getBoundingClientRect().width ?? 0
      : 0;

    if (isExpanded) {
      peakExpandedActionsWidthRef.current = Math.max(
        peakExpandedActionsWidthRef.current,
        liveActionsWidth
      );
    } else {
      peakExpandedActionsWidthRef.current = 0;
    }

    const actionsWidth = effectiveSingleRowActionsWidth({
      expanded: isExpanded,
      liveActionsWidth,
      peakExpandedActionsWidth: peakExpandedActionsWidthRef.current,
      value,
      hasSingleUrlAction,
    });

    let availableSingleRowWidth = computeAvailableSingleRowWidth({
      contentWidth,
      leftSlotWidth,
      actionsWidth,
      columnGap,
    });

    // Ensure single-row height is applied before reading native scrollHeight so a direct
    // jump from multi-line expanded height (e.g. 52px) -> collapsed never reads stale height.
    if (!isExpanded) {
      textareaEl.style.height = `${SINGLE_LINE_HEIGHT_PX}px`;
      textareaEl.style.overflowY = "hidden";
    }

    // While in single-row mode, never overestimate above the textarea's actual rendered width.
    if (!isExpanded && textareaEl.clientWidth > 0) {
      availableSingleRowWidth = Math.min(
        availableSingleRowWidth,
        textareaEl.clientWidth
      );
    }

    const nativeWrapped =
      !isExpanded &&
      value.length > 0 &&
      textareaEl.scrollHeight > SINGLE_LINE_HEIGHT_PX + 4;

    const nextExpanded = resolveSearchBarExpanded({
      currentlyExpanded: isExpanded,
      value,
      forceMultiline,
      measuredTextWidth,
      availableSingleRowWidth,
      nativeWrapped,
      isComposing: isComposingRef.current,
    });

    if (!nextExpanded) {
      peakExpandedActionsWidthRef.current = 0;
    }

    if (nextExpanded !== expandedRef.current) {
      expandedRef.current = nextExpanded;
      setExpanded(nextExpanded);
    }

    const nextIsExpanded = forceMultiline || (value.length > 0 && nextExpanded);
    if (nextIsExpanded === isExpanded) {
      syncTextareaHeightAndCaret(nextIsExpanded, value);
    }
  }, [value, forceMultiline, isExpanded, hasRightActions, hasSingleUrlAction, inputRef, syncTextareaHeightAndCaret]);

  // Measure synchronously before paint so expansion/collapse and auto-height never flash a frame
  React.useLayoutEffect(() => {
    measureAndSyncLayout();
  }, [measureAndSyncLayout, isExpanded, isContracted, singleSubmitting]);

  // Re-evaluate whenever the pill width (e.g. desktop morph, viewport resize) or right actions resize
  React.useEffect(() => {
    const gridEl = gridRef.current;
    const actionsEl = actionsRef.current;
    if (!gridEl || typeof ResizeObserver === "undefined") return;

    let rafId = 0;
    const scheduleMeasure = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        measureAndSyncLayout();
      });
    };

    const observer = new ResizeObserver(scheduleMeasure);
    observer.observe(gridEl);
    if (actionsEl) observer.observe(actionsEl);
    window.addEventListener("resize", scheduleMeasure);

    // Re-measure once web fonts finish loading so glyph width metrics stay exact
    const fontSet = document.fonts;
    fontSet?.ready.then(scheduleMeasure).catch(() => {});

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer.disconnect();
      window.removeEventListener("resize", scheduleMeasure);
    };
  }, [measureAndSyncLayout]);

  const placeholderText = bulkModeHint
    ? "粘贴多个网址，换行或逗号分隔…"
    : scope === "top-rated"
      ? "搜索高口碑工具…"
      : scope === "failed"
        ? "搜索补全失败的工具…"
        : "搜索工具或粘贴网址…";

  return (
    <div
      ref={containerRef}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setEngaged(false);
      }}
      onFocus={() => {
        if (mountedRef.current) {
          setEngaged(true);
        }
      }}
      className="mx-auto w-full max-w-[740px]"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-center sm:gap-0">
        {/* Main Elastic Tactile Pill — Single-row pill for short input; expands naturally when width exceeded */}
        <div
          data-expanded={isExpanded ? "true" : "false"}
          onPointerDown={(event) => {
            setEngaged(true);
            const target = event.target as HTMLElement | null;
            if (target && !target.closest("button, textarea")) {
              requestAnimationFrame(() => inputRef.current?.focus());
            }
          }}
          className={cn(
            "pill-morph search-pill-surface relative w-full",
            isExpanded ? "rounded-[22px]" : "min-h-[52px] rounded-[26px]",
            isContracted ? "sm:max-w-[476px]" : "sm:max-w-[740px]"
          )}
        >
          {/* Off-flow typography mirrors for exact single-row width & caret scroll calculations */}
          <div
            aria-hidden="true"
            className="pointer-events-none invisible absolute inset-x-0 top-0 -z-10 h-0 overflow-hidden"
          >
            <span
              ref={singleLineMirrorRef}
              className="inline-block whitespace-pre font-sans font-normal tracking-normal text-[16px] sm:text-[15px] leading-[26px]"
            />
            <div
              ref={caretMirrorRef}
              className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] font-sans font-normal tracking-normal text-[16px] sm:text-[15px] leading-[26px]"
            />
          </div>

          {/* Single CSS Grid keeps the exact same <textarea> node mounted across single-row <-> expanded */}
          <div
            ref={gridRef}
            className={cn(
              "grid w-full pl-4 pr-2.5 sm:pl-4.5 sm:pr-3 gap-x-2.5 sm:gap-x-3",
              isExpanded
                ? "grid-cols-[auto_minmax(0,1fr)] gap-y-2 pt-3 pb-2.5"
                : hasRightActions
                  ? "min-h-[52px] grid-cols-[auto_minmax(0,1fr)_auto] items-center py-2.5"
                  : "min-h-[52px] grid-cols-[auto_minmax(0,1fr)] items-center py-2.5"
            )}
          >
            {/* Child 1: Search Icon — left in single-row, moves to bottom-left action row when expanded */}
            <div
              ref={leftSlotRef}
              className={cn(
                "flex shrink-0 items-center justify-center",
                isExpanded
                  ? "col-start-1 row-start-2 h-8 text-muted-foreground"
                  : "col-start-1 row-start-1 text-foreground"
              )}
            >
              <Search
                aria-hidden="true"
                className="h-[18px] w-[18px] shrink-0 stroke-[2]"
              />
            </div>

            {/* Child 2: Permanent <textarea> — single-row center, full-width top row when expanded */}
            <textarea
              ref={inputRef}
              wrap="soft"
              rows={1}
              value={value}
              onChange={(e) => {
                setEngaged(true);
                onChange(e.target.value);
              }}
              onCompositionStart={() => {
                isComposingRef.current = true;
              }}
              onCompositionEnd={() => {
                isComposingRef.current = false;
                requestAnimationFrame(() => measureAndSyncLayout());
              }}
              onPaste={onPaste}
              onClick={() => setEngaged(true)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
                if (e.key !== "Escape") {
                  setEngaged(true);
                } else if (!value && scope === "all" && !bulkModeHint) {
                  setEngaged(false);
                  inputRef.current?.blur();
                }
                onKeyDown(e);
              }}
              placeholder={placeholderText}
              aria-label="搜索工具或粘贴网址"
              className={cn(
                "w-full min-w-0 resize-none bg-transparent p-0 font-sans font-normal tracking-normal text-[16px] sm:text-[15px] leading-[26px] text-foreground placeholder:text-[#5b6a80] focus:outline-none break-words [overflow-wrap:anywhere] overscroll-contain",
                isExpanded
                  ? "col-span-2 row-start-1 pr-1.5"
                  : "col-start-2 row-start-1 overflow-hidden"
              )}
            />

            {/* Child 3: Actions — right in single-row, moves to bottom-right action row when expanded */}
            <div
              ref={actionsRef}
              className={cn(
                "shrink-0 items-center gap-1.5",
                hasRightActions ? "flex" : "hidden",
                isExpanded
                  ? "col-start-2 row-start-2 justify-self-end self-center min-h-8"
                  : "col-start-3 row-start-1 justify-self-end self-center"
              )}
            >
              {pasteImporting && (
                <span
                  aria-label="正在导入粘贴的网址"
                  className="motion-pop inline-flex h-7 items-center gap-1 rounded-full bg-white/80 px-2.5 text-[11.5px] text-muted-foreground border border-border/80"
                >
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                  <span>导入中</span>
                </span>
              )}

              {value && (
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    inputRef.current?.focus();
                  }}
                  aria-label="清空输入"
                  className="touch-hit flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-black/8 hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {hasSingleUrlAction && analysis.singleUrl && (
                analysis.singleUrl.existingToolId ? (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={onSingleUrlAction}
                    className="h-8 rounded-full px-3 sm:px-3.5 text-[12.5px] whitespace-nowrap"
                  >
                    <span>查看已收藏工具</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="brand"
                    size="sm"
                    onClick={onSingleUrlAction}
                    disabled={singleSubmitting}
                    className="h-8 rounded-full px-3 sm:px-3.5 text-[12.5px] whitespace-nowrap"
                  >
                    {singleSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" />
                    )}
                    <span>{isOnline ? "添加到 Toolbox" : "暂存待同步"}</span>
                  </Button>
                )
              )}

              {showShortcutHint && (
                <kbd
                  aria-hidden="true"
                  className="hidden sm:inline-flex h-6 min-w-6 items-center justify-center rounded-full border border-[var(--border-strong)]/80 bg-card/85 px-1.5 font-mono text-[11px] text-muted-foreground"
                >
                  /
                </kbd>
              )}
            </div>
          </div>
        </div>

        {/* Circular Contextual Shortcuts — smoothly revealed when pill contracts */}
        <div
          role="toolbar"
          aria-label="快捷视图与操作"
          inert={!isContracted}
          className={cn(
            "orb-rail flex items-center justify-center gap-2.5 overflow-hidden",
            isContracted
              ? "mt-2.5 sm:mt-0 max-h-16 opacity-100 sm:ml-3 sm:max-w-[252px] sm:overflow-visible"
              : "max-h-0 opacity-0 pointer-events-none sm:max-h-16 sm:max-w-0 sm:ml-0"
          )}
        >
          <ShortcutOrb
            label="全部工具"
            active={scope === "all" && !bulkModeHint}
            revealed={isContracted}
            delayMs={0}
            onClick={() => {
              setEngaged(true);
              if (bulkModeHint) onToggleBulkMode();
              onScopeChange("all");
              inputRef.current?.focus();
            }}
          >
            <LayoutGrid className="h-[18px] w-[18px] stroke-[1.8]" />
          </ShortcutOrb>

          <ShortcutOrb
            label="高口碑工具（好评率 ≥ 60%）"
            active={scope === "top-rated" && !bulkModeHint}
            revealed={isContracted}
            delayMs={staggering ? 35 : 0}
            onClick={() => {
              setEngaged(true);
              if (bulkModeHint) onToggleBulkMode();
              onScopeChange(scope === "top-rated" ? "all" : "top-rated");
              inputRef.current?.focus();
            }}
          >
            <FolderHeart className="h-[18px] w-[18px] stroke-[1.8]" />
          </ShortcutOrb>

          <ShortcutOrb
            label="查看产品更新动态流"
            revealed={isContracted}
            delayMs={staggering ? 65 : 0}
            onClick={() => {
              onNavigateFeed();
            }}
          >
            <Activity className="h-[18px] w-[18px] stroke-[1.8]" />
          </ShortcutOrb>

          <ShortcutOrb
            label={bulkModeHint ? "退出批量粘贴模式" : "批量粘贴导入网址"}
            active={bulkModeHint || analysis.mode === "bulk-url"}
            revealed={isContracted}
            delayMs={staggering ? 90 : 0}
            onClick={() => {
              setEngaged(true);
              onToggleBulkMode();
              requestAnimationFrame(() => inputRef.current?.focus());
            }}
          >
            <CopyPlus className="h-[18px] w-[18px] stroke-[1.8]" />
          </ShortcutOrb>
        </div>
      </div>

      {/* Compact active shortcut indicator (bulk mode only; scope is shown in the library toolbar below) */}
      {isContracted && bulkModeHint && (
        <div className="mt-2 flex items-center justify-center gap-2 text-[11.5px] text-muted-foreground">
          <span className="motion-pop inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-border)] bg-[var(--brand-soft)] px-2.5 py-0.5 text-[var(--brand-ink)]">
            <span>批量粘贴模式</span>
            <button
              type="button"
              onClick={onToggleBulkMode}
              className="touch-hit hover:opacity-75 cursor-pointer"
              aria-label="关闭批量模式"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        </div>
      )}
    </div>
  );
}

function ShortcutOrb({
  label,
  active,
  revealed,
  delayMs,
  onClick,
  children,
}: {
  label: string;
  active?: boolean;
  revealed: boolean;
  delayMs: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={active}
      tabIndex={revealed ? 0 : -1}
      data-active={active ? "true" : "false"}
      data-revealed={revealed ? "true" : "false"}
      onClick={onClick}
      // Stagger only while the rail is entering; hide, hover and press release are never delayed
      style={{ "--orb-delay": revealed ? `${delayMs}ms` : "0ms" } as React.CSSProperties}
      className="search-orb-btn flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full cursor-pointer"
    >
      {children}
    </button>
  );
}
