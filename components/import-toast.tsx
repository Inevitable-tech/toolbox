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
import { toast as sonner } from "sonner";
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
   * "toast" floats at the bottom of the viewport via Sonner (swipe down to dismiss).
   * "inline" renders in flow, attached under the search composer, so the feedback
   * appears where the user's attention already is.
   */
  placement?: "toast" | "inline";
}

const DEFAULT_AUTO_DISMISS_MS = 8500;
const ERROR_AUTO_DISMISS_MS = 10000;

function toneClassesFor(tone: ImportToastTone) {
  return tone === "ok"
    ? "border-[var(--positive-border)] bg-[var(--positive-soft)] text-[var(--positive)]"
    : tone === "info"
      ? "border-border bg-card text-foreground"
      : tone === "warning"
        ? "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]"
        : "border-[var(--negative-border)] bg-[var(--negative-soft)] text-[var(--negative)]";
}

function detailClassesFor(tone: ImportToastTone) {
  return tone === "ok"
    ? "text-[var(--positive)]/85"
    : tone === "info"
      ? "text-muted-foreground"
      : tone === "warning"
        ? "text-[var(--warning)]/85"
        : "text-[var(--negative)]/85";
}

interface ToastCardProps {
  view: ImportToastData;
  undoing: boolean;
  placement: "toast" | "inline";
  /** Inline only: drives the CSS enter/exit. Sonner animates the floating toast itself. */
  state?: "open" | "closed";
  onUndo: () => void;
  onAction?: () => void;
  onDismiss: () => void;
  onPauseChange: (paused: boolean) => void;
}

function ToastCard({
  view,
  undoing,
  placement,
  state,
  onUndo,
  onAction,
  onDismiss,
  onPauseChange,
}: ToastCardProps) {
  const inline = placement === "inline";
  const isAssertive = view.tone === "error";
  const closed = state === "closed";

  return (
    <div
      role={isAssertive ? "alert" : "status"}
      data-state={inline ? state : undefined}
      data-placement={placement}
      aria-hidden={closed ? true : undefined}
      inert={closed}
      onMouseEnter={() => onPauseChange(true)}
      onMouseLeave={() => onPauseChange(false)}
      onFocusCapture={() => onPauseChange(true)}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          onPauseChange(false);
        }
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onDismiss();
        }
      }}
      className={cn(
        "pointer-events-auto relative flex w-full items-center justify-between gap-3 overflow-hidden border px-3.5 py-2.5 text-[13px]",
        // Inline notices animate with CSS; Sonner moves the floating one, so it only fades colour.
        inline
          ? "toast-surface rounded-[12px]"
          : "rounded-xl shadow-[0_12px_32px_-12px_rgba(20,20,19,0.24),0_2px_6px_rgba(20,20,19,0.06)] transition-colors duration-150",
        toneClassesFor(view.tone)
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
            <div className={cn("mt-0.5 text-[12px] break-words", detailClassesFor(view.tone))}>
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
            className="press-scale inline-flex h-7 cursor-pointer items-center rounded-md bg-primary px-2.5 text-[12px] font-medium text-primary-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-11 pointer-coarse:px-3.5"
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
  );
}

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

  // Parents pass fresh callbacks on most renders; read them through a ref so the
  // Sonner toast is only re-pushed when its content changes.
  const handlers = React.useRef({ onUndo, onAction, onDismiss });
  const liveId = React.useRef<string | null>(toast?.id ?? null);
  React.useLayoutEffect(() => {
    handlers.current = { onUndo, onAction, onDismiss };
    liveId.current = toast?.id ?? null;
  });

  const effectiveDuration =
    autoDismissMs ??
    (toast?.tone === "error" || toast?.tone === "warning"
      ? ERROR_AUTO_DISMISS_MS
      : DEFAULT_AUTO_DISMISS_MS);

  // One auto-dismiss timer for both placements, paused on hover, focus, or while work runs.
  // Sonner's own timer is fixed when a toast mounts, so it can't follow busy -> done.
  React.useEffect(() => {
    if (!toast || paused || undoing || toast.busy) return;
    const timer = window.setTimeout(() => {
      handlers.current.onDismiss();
    }, effectiveDuration);
    return () => window.clearTimeout(timer);
  }, [toast, paused, undoing, effectiveDuration]);

  // Reset pause state whenever a new toast appears
  React.useEffect(() => {
    setPaused(false);
  }, [toast?.id]);

  // ---- Floating placement: one Sonner slot per instance, replaced in place ----
  const sonnerId = React.useId();

  React.useEffect(() => {
    if (inline) return;
    if (!toast) {
      sonner.dismiss(sonnerId);
      return;
    }
    const shownId = toast.id;
    // Sonner reports programmatic dismissals too; only forward the ones for the toast still live.
    const forwardDismiss = () => {
      if (liveId.current === shownId) handlers.current.onDismiss();
    };
    sonner.custom(
      () => (
        <ToastCard
          view={toast}
          undoing={undoing}
          placement="toast"
          onUndo={() => handlers.current.onUndo()}
          onAction={handlers.current.onAction ? () => handlers.current.onAction?.() : undefined}
          onDismiss={forwardDismiss}
          onPauseChange={setPaused}
        />
      ),
      {
        id: sonnerId,
        duration: Infinity,
        // Work that is still running (or being undone) can't be swiped away.
        dismissible: !toast.busy && !undoing,
        onDismiss: forwardDismiss,
      }
    );
  }, [inline, toast, undoing, sonnerId]);

  React.useEffect(() => {
    if (inline) return;
    return () => {
      sonner.dismiss(sonnerId);
    };
  }, [inline, sonnerId]);

  // ---- Inline placement: keep the last toast mounted briefly so it can leave ----
  const [shown, setShown] = React.useState<ImportToastData | null>(toast);

  React.useEffect(() => {
    if (!inline) return;
    if (toast) {
      setShown(toast);
      return;
    }
    const timer = window.setTimeout(() => setShown(null), EXIT_MS);
    return () => window.clearTimeout(timer);
  }, [inline, toast]);

  // Sonner owns the live region and the DOM for floating toasts.
  if (!inline) return null;

  const view = toast ?? shown;
  if (!view) return null;

  return (
    <div
      className="mx-auto w-full max-w-[740px]"
      aria-live={view.tone === "error" ? "assertive" : "polite"}
      aria-atomic="true"
    >
      <ToastCard
        view={view}
        undoing={undoing}
        placement="inline"
        state={toast ? "open" : "closed"}
        onUndo={onUndo}
        onAction={onAction}
        onDismiss={onDismiss}
        onPauseChange={setPaused}
      />
    </div>
  );
}
