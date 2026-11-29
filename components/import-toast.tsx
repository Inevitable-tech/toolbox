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
  busy?: boolean;
}

interface ImportToastProps {
  toast: ImportToastData | null;
  undoing: boolean;
  onUndo: () => void;
  onDismiss: () => void;
  /** Auto-dismiss delay in ms. Paused on hover/focus or while busy/undoing. */
  autoDismissMs?: number;
}

const DEFAULT_AUTO_DISMISS_MS = 8500;
const ERROR_AUTO_DISMISS_MS = 10000;

export function ImportToast({
  toast,
  undoing,
  onUndo,
  onDismiss,
  autoDismissMs,
}: ImportToastProps) {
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

  const isAssertive = toast?.tone === "error";

  const toneClasses = toast
    ? toast.tone === "ok"
      ? "border-[var(--positive-border)] bg-[var(--positive-soft)] text-[var(--positive)]"
      : toast.tone === "info"
        ? "border-border bg-card text-foreground"
        : toast.tone === "warning"
          ? "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]"
          : "border-[var(--negative-border)] bg-[var(--negative-soft)] text-[var(--negative)]"
    : "";

  const detailClasses = toast
    ? toast.tone === "ok"
      ? "text-[var(--positive)]/85"
      : toast.tone === "info"
        ? "text-muted-foreground"
        : toast.tone === "warning"
          ? "text-[var(--warning)]/85"
          : "text-[var(--negative)]/85"
    : "";

  return (
    <div
      className="pointer-events-none fixed inset-x-0 bottom-5 z-50 flex justify-center px-4"
      aria-live={isAssertive ? "assertive" : "polite"}
      aria-atomic="true"
    >
      {toast ? (
        <div
          key={toast.id}
          role={isAssertive ? "alert" : "status"}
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
            "pill-motion pointer-events-auto flex w-full max-w-[540px] items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-[13px] shadow-[0_12px_32px_-12px_rgba(20,20,19,0.24),0_2px_6px_rgba(20,20,19,0.06)]",
            toneClasses
          )}
        >
          <div className="flex min-w-0 flex-1 items-start gap-2.5">
            <span className="mt-0.5 shrink-0" aria-hidden="true">
              {toast.busy || undoing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : toast.tone === "ok" ? (
                <Check className="h-4 w-4" />
              ) : toast.tone === "info" ? (
                <Info className="h-4 w-4 text-muted-foreground" />
              ) : (
                <AlertTriangle className="h-4 w-4" />
              )}
            </span>

            <div className="min-w-0 flex-1 leading-snug">
              <div className="font-medium break-words">{toast.text}</div>
              {toast.detail && (
                <div className={cn("mt-0.5 text-[12px] break-words", detailClasses)}>
                  {toast.detail}
                </div>
              )}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {toast.canUndo && !toast.busy && (
              <button
                type="button"
                onClick={onUndo}
                disabled={undoing}
                className={cn(
                  "inline-flex h-7 items-center gap-1 rounded-md border px-2.5 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:ring-offset-1",
                  toast.tone === "ok"
                    ? "border-[var(--positive-border)] bg-white/90 text-[var(--positive)] hover:bg-white"
                    : toast.tone === "warning"
                      ? "border-[var(--warning-border)] bg-white/90 text-[var(--warning)] hover:bg-white"
                      : "border-border bg-white/90 text-foreground hover:bg-white"
                )}
              >
                {undoing ? (
                  <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                ) : (
                  <RotateCcw className="h-3 w-3" aria-hidden="true" />
                )}
                <span>{undoing ? "撤销中…" : toast.undoLabel ?? "撤销"}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onDismiss}
              aria-label="关闭提示"
              className="flex h-7 w-7 items-center justify-center rounded-md opacity-70 transition-opacity hover:opacity-100 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
