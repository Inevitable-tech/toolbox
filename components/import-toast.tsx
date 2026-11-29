"use client";

import * as React from "react";
import {
  AlertTriangle,
  Check,
  Info,
  Loader2,
  RotateCcw,
  X,
} from "lucide-react";
import type { ImportToastTone } from "@/lib/paste-import";
import { cn } from "@/lib/utils";

export interface ImportToastData {
  id: string;
  tone: ImportToastTone;
  text: string;
  detail?: string;
  canUndo: boolean;
  undoLabel?: string;
  actionLabel?: string;
  busy?: boolean;
  /** Determinate progress for multi-item imports. Visual only; text stays stable for screen readers. */
  progress?: { done: number; total: number };
}

const EXIT_MS = 170;

interface ImportToastProps {
  toast: ImportToastData | null;
  undoing: boolean;
  onUndo: () => void;
  onAction?: () => void;
  onDismiss: () => void;
  /** Auto-dismiss delay in ms. Paused on hover/focus or while busy/undoing. */
  autoDismissMs?: number;
  /**
   * "toast" floats at the bottom of the viewport (paste happened away from any field).
   * "inline" renders in flow, attached under the search composer, so the feedback
   * appears where the user's attention already is.
   */
  placement?: "toast" | "inline";
}

const DEFAULT_AUTO_DISMISS_MS = 8500;
const ERROR_AUTO_DISMISS_MS = 10000;

export function ImportToast({
  toast,
  undoing,
  onUndo,
  onAction,
  onDismiss,
  autoDismissMs,
  placement = "toast",
}: ImportToastProps) {
  const inline = placement === "inline";
  const [paused, setPaused] = React.useState(false);

  const effectiveDuration =
    autoDismissMs ??
    (toast?.tone === "error" || toast?.tone === "warning"
      ? ERROR_AUTO_DISMISS_MS
      : DEFAULT_AUTO_DISMISS_MS);

  // Auto-dismiss timer — paused whenever pointer hovers, keyboard focus is inside, or async work runs
  React.useEffect(() => {
    if (!toast || paused || undoing || toast.busy) return;
    const timer = window.setTimeout(() => {
      onDismiss();
    }, effectiveDuration);
    return () => window.clearTimeout(timer);
  }, [toast, paused, undoing, effectiveDuration, onDismiss]);

  // Reset pause state whenever a new toast appears
  React.useEffect(() => {
    setPaused(false);
  }, [toast?.id]);

  // Keep the last toast mounted briefly after dismissal so it can leave instead of vanishing.
  // A new toast arriving mid-exit simply retargets the CSS transition back to open.
  const [shown, setShown] = React.useState<ImportToastData | null>(toast);

  React.useEffect(() => {
    if (toast) {
      setShown(toast);
      return;
    }
    const timer = window.setTimeout(() => setShown(null), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const view = toast ?? shown;
  const isAssertive = view?.tone === "error";

  const toneClasses = view
    ? view.tone === "ok"
      ? "border-[var(--positive-border)] bg-[var(--positive-soft)] text-[var(--positive)]"
      : view.tone === "info"
        ? "border-border bg-card text-foreground"
        : view.tone === "warning"
          ? "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]"
          : "border-[var(--negative-border)] bg-[var(--negative-soft)] text-[var(--negative)]"
    : "";

  const detailClasses = view
    ? view.tone === "ok"
      ? "text-[var(--positive)]/85"
      : view.tone === "info"
        ? "text-muted-foreground"
        : view.tone === "warning"
          ? "text-[var(--warning)]/85"
          : "text-[var(--negative)]/85"
    : "";

  // Inline: take no space in the flow when there is nothing to show
  if (inline && !view) return null;

  return (
    <div
      className={
        inline
          ? "mx-auto w-full max-w-[740px]"
          : "pointer-events-none fixed inset-x-0 bottom-[max(1.25rem,calc(env(safe-area-inset-bottom)+0.5rem))] z-50 flex justify-center px-4"
      }
      aria-live={isAssertive ? "assertive" : "polite"}
      aria-atomic="true"
    >
      {view ? (
        <div
          role={isAssertive ? "alert" : "status"}
          data-state={toast ? "open" : "closed"}
          data-placement={placement}
          aria-hidden={toast ? undefined : true}
          inert={!toast}
          onMouseEnter={() => setPaused(true)}
          onMouseLeave={() => setPaused(false)}
          onFocusCapture={() => setPaused(true)}
          onBlurCapture={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
              setPaused(false);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.stopPropagation();
              onDismiss();
            }
          }}
          className={cn(
            "toast-surface pointer-events-auto relative flex w-full items-center justify-between gap-3 overflow-hidden border px-3.5 py-2.5 text-[13px]",
            inline
              ? "rounded-[12px]"
              : "max-w-[540px] rounded-xl shadow-[0_12px_32px_-12px_rgba(20,20,19,0.24),0_2px_6px_rgba(20,20,19,0.06)]",
            toneClasses
          )}
        >
          {/* Keyed inner content crossfades when the same surface moves busy -> done -> undone */}
          <div key={view.id} className="motion-swap flex min-w-0 flex-1 items-start gap-2.5">
            <span className="mt-0.5 shrink-0" aria-hidden="true">
              {view.busy || undoing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : view.tone === "ok" ? (
                <Check className="h-4 w-4" />
              ) : view.tone === "info" ? (
                <Info className="h-4 w-4 text-muted-foreground" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              )}
            </span>

            <div className="min-w-0 flex-1 leading-snug">
              <div className="font-medium break-words">{view.text}</div>
              {view.detail && (
                <div className={cn("mt-0.5 text-[12px] break-words", detailClasses)}>
                  {view.detail}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {view.actionLabel && onAction && (
              <button
                type="button"
                onClick={onAction}
                className="inline-flex h-7 cursor-pointer items-center rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:px-3.5"
              >
                {view.actionLabel}
              </button>
            )}
            {view.canUndo && !view.busy && (
              <button
                type="button"
                onClick={onUndo}
                disabled={undoing}
                className={cn(
                  "motion-pop inline-flex h-7 pointer-coarse:h-11 items-center gap-1 rounded-md border px-2.5 pointer-coarse:px-3.5 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1",
                  view.tone === "ok"
                    ? "border-[var(--positive-border)] bg-white/90 text-[var(--positive)] hover:bg-white"
                    : view.tone === "warning"
                      ? "border-[var(--warning-border)] bg-white/90 text-[var(--warning)] hover:bg-white"
                      : "border-border bg-white/90 text-foreground hover:bg-white"
                )}
              >
                {undoing ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{undoing ? "撤销中…" : view.undoLabel ?? "撤销"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onDismiss}
              aria-label="关闭提示"
              className="flex h-7 w-7 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
          {view.progress && view.progress.total > 1 && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] bg-foreground/[0.06]"
            >
              <div
                className="progress-fill dither-matrix-brand h-full w-full bg-[var(--brand)]/70"
                style={{
                  transform: `scaleX(${Math.min(1, view.progress.done / view.progress.total)})`,
                }}
              />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
