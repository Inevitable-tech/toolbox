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
import type { InputAnalysis } from "@/lib/url-parser";
import { cn } from "@/lib/utils";

export type InventoryScope = "all" | "top-rated";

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
  const mountedRef = React.useRef(false);
  const [engaged, setEngaged] = React.useState(false);

  React.useEffect(() => {
    const id = requestAnimationFrame(() => {
      mountedRef.current = true;
    });
    return () => cancelAnimationFrame(id);
  }, []);

  const isMultiline =
    bulkModeHint || analysis.mode === "bulk-url" || value.includes("\n");

  const isContracted =
    engaged ||
    value.length > 0 ||
    scope !== "all" ||
    bulkModeHint;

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

  // Auto-size textarea smoothly between 1-line pill and multi-line paste
  React.useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    if (!isMultiline) {
      el.style.height = "26px";
    } else {
      const next = Math.min(Math.max(el.scrollHeight, 68), 172);
      el.style.height = `${next}px`;
    }
  }, [value, isMultiline, inputRef]);

  const placeholderText = bulkModeHint
    ? "粘贴多个官网或仓库地址，支持换行、空行及中英文逗号分隔…"
    : isContracted
      ? scope === "top-rated"
        ? "在精选高口碑工具中搜索…"
        : "搜索工具、场景，或粘贴网址…"
      : "搜索工具名称、域名、场景，或粘贴网址…";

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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-center sm:gap-0">
        {/* Main Elastic Tactile Pill — Wide at rest, elastically contracts to reveal 4 circular orbs */}
        <div
          onPointerDown={() => setEngaged(true)}
          className={cn(
            "pill-motion search-pill-surface relative flex w-full items-center transition-[max-width,border-radius,box-shadow,background-color,border-color] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
            isMultiline ? "rounded-[24px] items-start py-3" : "min-h-[52px] rounded-full py-2.5",
            isContracted ? "sm:max-w-[476px]" : "sm:max-w-[740px]"
          )}
        >
          <div
            className={cn(
              "flex w-full items-center gap-3 pl-4.5 pr-3",
              isMultiline && "items-start"
            )}
          >
            <Search
              aria-hidden="true"
              className={cn(
                "h-[18px] w-[18px] shrink-0 text-foreground stroke-[2]",
                isMultiline && "mt-1"
              )}
            />

            <textarea
              ref={inputRef}
              wrap={isMultiline ? "soft" : "off"}
              rows={isMultiline ? 3 : 1}
              value={value}
              onChange={(e) => {
                setEngaged(true);
                onChange(e.target.value);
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
              className="w-full resize-none bg-transparent text-[15px] leading-[26px] text-foreground placeholder:text-[#6e6a61] focus:outline-none"
            />

            {/* Right controls inside the pill */}
            <div
              className={cn(
                "flex shrink-0 items-center gap-1.5",
                isMultiline && "mt-0.5"
              )}
            >
              {pasteImporting && (
                <span
                  aria-label="正在导入粘贴的网址"
                  className="inline-flex h-7 items-center gap-1 rounded-full bg-white/80 px-2.5 text-[11.5px] text-muted-foreground border border-border/80"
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
                  className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-black/8 hover:text-foreground cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}

              {analysis.mode === "single-url" && analysis.singleUrl && (
                analysis.singleUrl.existingToolId ? (
                  <Button
                    type="button"
                    variant="default"
                    size="sm"
                    onClick={onSingleUrlAction}
                    className="h-8 rounded-full px-3.5 text-[12.5px]"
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
                    className="h-8 rounded-full px-3.5 text-[12.5px]"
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

              {!isContracted && !value && (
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
          className={cn(
            "pill-motion flex items-center justify-center gap-2.5 overflow-hidden transition-[max-width,opacity,transform,margin] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]",
            isContracted
              ? "mt-2.5 sm:mt-0 max-h-16 opacity-100 translate-x-0 sm:ml-3 sm:max-w-[252px] sm:overflow-visible"
              : "max-h-0 opacity-0 pointer-events-none sm:max-h-16 sm:max-w-0 sm:ml-0 sm:translate-x-2"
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
            delayMs={30}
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
            delayMs={60}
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
            delayMs={90}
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

      {/* Subtle active shortcut indicator for clarity */}
      {isContracted && (scope === "top-rated" || bulkModeHint) && (
        <div className="mt-2.5 flex items-center justify-center gap-2 text-[11.5px] text-muted-foreground">
          {scope === "top-rated" && !bulkModeHint && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-0.5 text-foreground">
              <span>已筛选：高口碑工具（好评率 ≥ 60%）</span>
              <button
                type="button"
                onClick={() => onScopeChange("all")}
                className="text-muted-foreground hover:text-foreground cursor-pointer"
                aria-label="取消高口碑筛选"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          {bulkModeHint && (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--brand-border)] bg-[var(--brand-soft)] px-3 py-0.5 text-[var(--brand-ink)]">
              <span>批量粘贴模式 · 支持换行、空行及中英文逗号分隔</span>
              <button
                type="button"
                onClick={onToggleBulkMode}
                className="hover:opacity-75 cursor-pointer"
                aria-label="关闭批量模式"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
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
      onClick={onClick}
      style={{ transitionDelay: revealed ? `${delayMs}ms` : "0ms" }}
      className={cn(
        "pill-motion search-orb-btn flex h-[52px] w-[52px] shrink-0 items-center justify-center rounded-full transition-[transform,opacity,background-color,border-color,color,box-shadow] duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] cursor-pointer",
        revealed ? "scale-100 opacity-100" : "scale-75 opacity-0"
      )}
    >
      {children}
    </button>
  );
}
