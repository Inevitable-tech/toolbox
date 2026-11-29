"use client";

import * as React from "react";
import { ArrowRight, Loader2, Plus, X } from "lucide-react";
import {
  BULK_EMPTY_MIN_HEIGHT_PX,
  SINGLE_LINE_HEIGHT_PX,
  computeTextareaMaxHeight,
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
  bulkModeHint: boolean;
  onToggleBulkMode: () => void;
  onSingleUrlAction: () => void;
  singleSubmitting: boolean;
  pasteImporting?: boolean;
  isOnline: boolean;
}

/** Matches the `.composer-presence[data-state="closed"]` exit duration in globals.css. */
const PRESENCE_EXIT_MS = 120;

/**
 * Keeps a conditional element mounted for its exit transition. Entering is
 * handled by `@starting-style`; leaving flips `data-state` to "closed" and
 * unmounts once the (interruptible) transition has had time to finish.
 */
function usePresence(open: boolean): boolean {
  const [lingering, setLingering] = React.useState(open);
  React.useEffect(() => {
    if (open) {
      setLingering(true);
      return;
    }
    const timer = window.setTimeout(() => setLingering(false), PRESENCE_EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [open]);
  return open || lingering;
}

/** Holds the last defined value so exiting content keeps its label while it fades. */
function useLastDefined<T>(value: T | undefined): T | undefined {
  const ref = React.useRef(value);
  if (value !== undefined) ref.current = value;
  return value ?? ref.current;
}

function presenceState(open: boolean) {
  return open ? "open" : "closed";
}

/**
 * Composer-style search box: input on top, a quiet action row underneath.
 * Scope filters and the feed live in the library toolbar and the nav, so the bar
 * only carries what belongs to the input itself: bulk paste, clear, and the URL action.
 */
export function PillSearchBar({
  inputRef,
  value,
  onChange,
  onKeyDown,
  onPaste,
  analysis,
  bulkModeHint,
  onToggleBulkMode,
  onSingleUrlAction,
  singleSubmitting,
  pasteImporting = false,
  isOnline,
}: PillSearchBarProps) {
  const liveSingleUrl = analysis.mode === "single-url" ? analysis.singleUrl : undefined;
  const singleUrl = useLastDefined(liveSingleUrl);
  const bulkActive = bulkModeHint || analysis.mode === "bulk-url";
  const hasValue = value.length > 0;

  const showChip = usePresence(bulkActive);
  const showImporting = usePresence(pasteImporting);
  const showSend = usePresence(Boolean(liveSingleUrl));

  // Auto-grow from one line up to a viewport-aware cap, then scroll. Height is
  // deliberately not transitioned: it follows typing, and a tween would fight the
  // collapse-to-measure step below and lag behind the caret.
  const resize = React.useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    const minHeight =
      bulkModeHint && el.value.length === 0 ? BULK_EMPTY_MIN_HEIGHT_PX : SINGLE_LINE_HEIGHT_PX;
    const maxHeight = computeTextareaMaxHeight(window.innerWidth, window.innerHeight);
    const prevScrollTop = el.scrollTop;
    el.style.height = "0px";
    const natural = el.scrollHeight;
    const scrollable = natural > maxHeight;
    el.style.height = `${Math.min(Math.max(natural, minHeight), maxHeight)}px`;
    el.style.overflowY = scrollable ? "auto" : "hidden";
    if (!scrollable) return;
    // Collapsing to measure resets scrollTop. Keep the caret in view: follow it to the
    // bottom when typing/pasting at the end, otherwise restore where the user was.
    const caretAtEnd = document.activeElement === el && el.selectionEnd === el.value.length;
    el.scrollTop = caretAtEnd ? el.scrollHeight : prevScrollTop;
  }, [bulkModeHint, inputRef]);

  React.useLayoutEffect(() => {
    resize();
  }, [value, resize]);

  React.useEffect(() => {
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, [resize]);

  const placeholder = bulkModeHint
    ? "粘贴多个网址，换行或逗号分隔…"
    : "搜索工具，或粘贴网址收藏…";

  return (
    <div className="mx-auto w-full max-w-[740px]">
      <div
        onPointerDown={(event) => {
          const target = event.target as HTMLElement | null;
          if (target && !target.closest("button, textarea")) {
            event.preventDefault();
            inputRef.current?.focus();
          }
        }}
        className="search-composer flex cursor-text flex-col gap-2 rounded-[20px] px-4 pt-3.5 pb-2.5"
      >
        <textarea
          ref={inputRef}
          rows={1}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={onPaste}
          onKeyDown={(e) => {
            if (e.key === "Escape" && !value && !bulkModeHint) {
              inputRef.current?.blur();
            }
            onKeyDown(e);
          }}
          placeholder={placeholder}
          aria-label="搜索工具或粘贴网址"
          className="block w-full min-w-0 resize-none bg-transparent p-0 font-sans text-[16px] sm:text-[15px] leading-[26px] text-foreground placeholder:text-muted-foreground focus:outline-none break-words [overflow-wrap:anywhere] overscroll-contain"
        />

        {/* Conditional items sit on the free side of each cluster, so entering or
            leaving never pushes a neighbour; clear and `/` share one fixed slot. */}
        <div className="flex h-8 items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                onToggleBulkMode();
                requestAnimationFrame(() => inputRef.current?.focus());
              }}
              aria-pressed={bulkModeHint}
              aria-label={bulkModeHint ? "退出批量粘贴" : "批量粘贴网址"}
              title={bulkModeHint ? "退出批量粘贴" : "批量粘贴网址"}
              className={cn(
                "composer-icon-btn touch-hit flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] cursor-pointer",
                bulkActive && "is-active"
              )}
            >
              <Plus aria-hidden="true" className="composer-plus h-[17px] w-[17px] stroke-[2]" />
            </button>

            {showChip && (
              <span
                data-state={presenceState(bulkActive)}
                aria-hidden={!bulkActive || undefined}
                className="composer-presence origin-left inline-flex h-7 min-w-0 items-center truncate rounded-full bg-[var(--brand-soft)] px-2.5 text-[12px] text-[var(--brand-ink)]"
              >
                批量粘贴
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {showImporting && (
              <span
                data-state={presenceState(pasteImporting)}
                aria-label={pasteImporting ? "正在导入粘贴的网址" : undefined}
                aria-hidden={!pasteImporting || undefined}
                className="composer-presence origin-right inline-flex h-7 items-center gap-1 px-1.5 text-[12px] text-muted-foreground"
              >
                <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                导入中
              </span>
            )}

            {showSend && singleUrl && (
              <span
                data-state={presenceState(Boolean(liveSingleUrl))}
                inert={!liveSingleUrl}
                className="composer-presence origin-right inline-flex"
              >
                <button
                  type="button"
                  onClick={onSingleUrlAction}
                  disabled={!singleUrl.existingToolId && singleSubmitting}
                  className="composer-send touch-hit inline-flex h-8 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-medium whitespace-nowrap cursor-pointer disabled:cursor-default disabled:opacity-60"
                >
                  {singleUrl.existingToolId ? (
                    <>
                      查看已收藏
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </>
                  ) : (
                    <>
                      {singleSubmitting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                      ) : (
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      {isOnline ? "收藏" : "暂存"}
                    </>
                  )}
                </button>
              </span>
            )}

            <span className="grid h-8 w-8 shrink-0 place-items-center [&>*]:col-start-1 [&>*]:row-start-1">
              <kbd
                aria-hidden="true"
                data-state={presenceState(!hasValue)}
                className="composer-presence composer-kbd hidden sm:inline-flex h-6 min-w-6 items-center justify-center rounded-[6px] border border-border px-1.5 font-mono text-[11px] text-muted-foreground"
              >
                /
              </kbd>
              <span
                data-state={presenceState(hasValue)}
                inert={!hasValue}
                className="composer-presence inline-flex"
              >
                <button
                  type="button"
                  onClick={() => {
                    onChange("");
                    inputRef.current?.focus();
                  }}
                  aria-label="清空输入"
                  title="清空"
                  className="composer-icon-btn touch-hit flex h-8 w-8 items-center justify-center rounded-[10px] cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </span>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
