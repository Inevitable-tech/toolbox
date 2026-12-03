"use client";

import * as React from "react";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ChevronUp,
  ExternalLink,
  NotebookPen,
  RefreshCw,
  Share2,
  X,
} from "lucide-react";
import { DitherSpecimenCanvas } from "@/components/dither-primitives";
import { screenshotPreviewState } from "@/lib/screenshot-preview";
import { formatMonthlyVisits, type latestMonthlyVisits } from "@/lib/traffic";
import { cn } from "@/lib/utils";

type MonthlyVisits = ReturnType<typeof latestMonthlyVisits>;

interface ToolSitePreviewProps {
  url: string;
  name: string;
  domain: string;
  summary?: string | null;
  screenshotUrl?: string | null;
  screenshotCapturedAt?: string | null;
  unavailableReason?: string;
  visits: MonthlyVisits;
  /** Exact, screen-reader friendly traffic label (month, exact count, staleness). */
  visitsLabel: string;
  onClose: () => void;
  /** Omitted when the account/network state does not allow sharing. */
  onShare?: (trigger: HTMLButtonElement) => void;
  /** Omitted when notes are unavailable (signed out, or offline without cached detail). */
  onWriteNote?: (trigger: HTMLButtonElement) => void;
}

const SCROLL_THRESHOLD_PX = 12;
const SWIPE_PX = 24;

export function ToolSitePreview({
  url,
  name,
  domain,
  summary,
  screenshotUrl,
  screenshotCapturedAt,
  unavailableReason = "联网后可用",
  visits,
  visitsLabel,
  onClose,
  onShare,
  onWriteNote,
}: ToolSitePreviewProps) {
  const detailsId = React.useId();
  const scrollRef = React.useRef<HTMLDivElement>(null);
  const scrollAnchorRef = React.useRef(0);
  const prefersExpandedRef = React.useRef(true);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const domainRef = React.useRef<HTMLButtonElement>(null);
  const reloadRef = React.useRef<HTMLButtonElement>(null);
  const swipeStartRef = React.useRef<number | null>(null);
  const swipedRef = React.useRef(false);

  const [expanded, setExpanded] = React.useState(true);
  const [imageAttempt, setImageAttempt] = React.useState(0);
  const [checkedImage, setCheckedImage] = React.useState<{ url: string; state: "loaded" | "error" }>();
  const imageState = checkedImage && checkedImage.url === screenshotUrl ? checkedImage.state : undefined;

  const setDetailsExpanded = (open: boolean) => {
    if (!open && document.activeElement === reloadRef.current) {
      domainRef.current?.focus({ preventScroll: true });
    }
    setExpanded(open);
  };

  const toggleDetails = (open: boolean) => {
    prefersExpandedRef.current = open;
    setDetailsExpanded(open);
  };

  const onScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const position = Math.max(0, event.currentTarget.scrollTop);
    const delta = position - scrollAnchorRef.current;
    if (position === 0) {
      scrollAnchorRef.current = 0;
      setDetailsExpanded(prefersExpandedRef.current);
    } else if (Math.abs(delta) >= SCROLL_THRESHOLD_PX) {
      scrollAnchorRef.current = position;
      setDetailsExpanded(delta < 0 && prefersExpandedRef.current);
    }
  };

  const reload = () => {
    toggleDetails(true);
    setCheckedImage(undefined);
    setImageAttempt((attempt) => attempt + 1);
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  };

  const hasScreenshot = Boolean(screenshotUrl) && imageState !== "error";
  const capturedAt = screenshotCapturedAt ? new Date(screenshotCapturedAt) : null;
  const captureDate = capturedAt && Number.isFinite(capturedAt.getTime())
    ? capturedAt.toISOString().slice(0, 10)
    : null;

  return (
    <Dialog.Root open onOpenChange={(open) => { if (!open) onClose(); }}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[44] md:hidden" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            closeRef.current?.focus({ preventScroll: true });
          }}
          className="fixed inset-0 z-[45] bg-background outline-none md:hidden"
        >
          <Dialog.Title className="sr-only">{name} 官网预览</Dialog.Title>
          <div
            ref={scrollRef}
            onScroll={onScroll}
            className="absolute inset-0 overflow-y-auto overscroll-contain bg-[linear-gradient(to_bottom,var(--card)_55%,var(--background))] pt-[env(safe-area-inset-top)] [scrollbar-width:none]"
          >
            <div className="flex min-h-[calc(100%+48px)] flex-col">
              <div className="relative aspect-[8/5] w-full shrink-0 overflow-hidden bg-[#e7edf6]">
                {imageState !== "loaded" && (
                  <div aria-hidden="true" className={cn(
                    "absolute inset-0 bg-[url('/website-placeholder.webp')] bg-cover bg-center",
                    !hasScreenshot && "opacity-25"
                  )} />
                )}
                {hasScreenshot && screenshotUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={`${screenshotUrl}-${imageAttempt}`}
                    crossOrigin={screenshotUrl.startsWith("https://image.thum.io/") ? "anonymous" : undefined}
                    src={screenshotUrl}
                    alt={`${name} 官网截图`}
                    onLoad={(event) => setCheckedImage({ url: screenshotUrl, state: screenshotPreviewState(event.currentTarget) })}
                    onError={() => setCheckedImage({ url: screenshotUrl, state: "error" })}
                    className={cn("absolute inset-0 h-full w-full object-contain object-top motion-safe:transition-opacity", imageState !== "loaded" && "opacity-0")}
                  />
                ) : (
                  <div className="relative mx-auto mt-[clamp(1rem,12vw,12rem)] w-fit rounded-xl border border-border bg-card px-4 py-2 text-center shadow-sm">
                    <p className="text-[13px] text-muted-foreground">暂无官网截图</p>
                    <a href={url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-[13px] font-medium text-[var(--brand-ink)]">
                      在浏览器打开 <ExternalLink aria-hidden="true" className="size-3.5" />
                    </a>
                  </div>
                )}
              </div>
              <div aria-hidden="true" className="relative min-h-[calc(256px+env(safe-area-inset-bottom))] flex-1 overflow-hidden bg-[linear-gradient(to_bottom,var(--card),var(--background))]">
                <DitherSpecimenCanvas
                  seed={domain || name}
                  size="detail"
                  className="absolute inset-0 size-full opacity-15 [mask-image:linear-gradient(transparent,black_80%)]"
                />
              </div>
            </div>
          </div>

          <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col">
            {imageState === "loaded" && (
              <div className="mb-2 flex min-h-8 flex-wrap items-center justify-between gap-x-3 border-y border-border/70 bg-background/90 px-4 text-[12px] text-muted-foreground">
                <span>官网截图{captureDate && <> · <time dateTime={captureDate}>{captureDate}</time></>}</span>
                <a href={url} target="_blank" rel="noopener noreferrer" className="pointer-events-auto relative inline-flex min-h-8 items-center gap-1 font-medium text-[var(--brand-ink)] after:absolute after:inset-x-0 after:-inset-y-1.5">
                  在浏览器打开 <ExternalLink aria-hidden="true" className="size-3" />
                </a>
              </div>
            )}
            {/* Floating controls: Close, domain pill (toggles details), Reload */}
            <div className="grid grid-cols-[44px_minmax(0,1fr)_44px] items-center gap-2 px-3 pb-2">
              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="关闭预览"
                className={cn(
                  "pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground cursor-pointer",
                  "shadow-[0_2px_10px_-2px_rgba(15,23,38,0.2)] transition-colors hover:bg-secondary",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35"
                )}
              >
                <X aria-hidden="true" className="h-4 w-4" />
              </button>

              <button
                ref={domainRef}
                type="button"
                onClick={() => toggleDetails(!expanded)}
                aria-expanded={expanded}
                aria-controls={detailsId}
                aria-label={`${domain}，${expanded ? "收起" : "展开"}项目信息`}
                className={cn(
                  "pointer-events-auto inline-flex h-11 min-w-0 max-w-full items-center gap-1.5 justify-self-center rounded-full border border-border bg-card px-3.5 text-foreground cursor-pointer",
                  "shadow-[0_2px_10px_-2px_rgba(15,23,38,0.2)] transition-colors hover:bg-secondary",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35"
                )}
              >
                <span className="min-w-0 truncate font-mono text-[12px]">{domain}</span>
                <ChevronUp
                  aria-hidden="true"
                  className={cn(
                    "h-3.5 w-3.5 shrink-0 text-muted-foreground transition-transform duration-200 motion-reduce:transition-none",
                    expanded && "rotate-180"
                  )}
                />
              </button>

              <button
                ref={reloadRef}
                type="button"
                onClick={reload}
                aria-label="重新载入截图"
                tabIndex={expanded && screenshotUrl ? undefined : -1}
                aria-hidden={expanded && screenshotUrl ? undefined : true}
                className={cn(
                  "pointer-events-auto inline-flex h-11 w-11 items-center justify-center rounded-full border border-border bg-card text-foreground cursor-pointer",
                  "shadow-[0_2px_10px_-2px_rgba(15,23,38,0.2)] transition-[opacity,visibility,background-color] duration-200 hover:bg-secondary motion-reduce:transition-none",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35",
                  (!expanded || !screenshotUrl) && "invisible opacity-0"
                )}
              >
                <RefreshCw aria-hidden="true" className="h-4 w-4" />
              </button>
            </div>

            <section
              aria-label="项目操作"
              className="pointer-events-auto rounded-t-xl border-t border-border bg-card pb-[env(safe-area-inset-bottom)] shadow-[0_-4px_18px_-14px_rgba(15,23,38,0.22)]"
            >
              {/* Small handle: tap or swipe; the domain pill is the accessible toggle. */}
              <button
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                onPointerDown={(event) => {
                  swipeStartRef.current = event.clientY;
                  swipedRef.current = false;
                  event.currentTarget.setPointerCapture(event.pointerId);
                }}
                onPointerUp={(event) => {
                  const start = swipeStartRef.current;
                  swipeStartRef.current = null;
                  if (start === null) return;
                  const delta = event.clientY - start;
                  if (Math.abs(delta) >= SWIPE_PX) {
                    swipedRef.current = true;
                    toggleDetails(delta < 0);
                  }
                }}
                onPointerCancel={() => {
                  swipeStartRef.current = null;
                }}
                onClick={() => {
                  if (!swipedRef.current) toggleDetails(!expanded);
                  swipedRef.current = false;
                }}
                className="mx-auto flex h-3.5 w-16 touch-none items-end justify-center cursor-pointer"
              >
                <span className="h-[3px] w-8 rounded-full bg-[var(--border-strong)]" />
              </button>

              <div
                id={detailsId}
                inert={!expanded}
                className={cn(
                  "grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none",
                  expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]"
                )}
              >
                <div className="min-h-0 overflow-hidden">
                  <div className="mx-4 border-b border-border pb-4 pt-2.5">
                    <h2 className="truncate font-editorial text-[18px] font-medium leading-tight tracking-[-0.02em] text-foreground">
                      {name}
                    </h2>
                    {summary && (
                      <p className="mt-1.5 line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">
                        {summary}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1 px-2 pb-1.5">
                <div className="flex h-11 flex-col items-center justify-center leading-none">
                  <span className="sr-only">{visitsLabel}</span>
                  <span aria-hidden="true" className="font-mono text-[14px] font-semibold tabular-nums text-foreground">
                    {formatMonthlyVisits(visits?.value)}
                  </span>
                  <span aria-hidden="true" className="mt-1 text-[11px] text-muted-foreground">
                    {visits ? (visits.stale ? "月访问 · 滞后" : "月访问") : "暂无访问量"}
                  </span>
                </div>
                <PreviewAction
                  label="分享"
                  icon={<Share2 aria-hidden="true" className="h-3.5 w-3.5" />}
                  onActivate={onShare}
                  unavailableReason={unavailableReason}
                />
                <PreviewAction
                  label="写笔记"
                  icon={<NotebookPen aria-hidden="true" className="h-3.5 w-3.5" />}
                  onActivate={onWriteNote}
                  unavailableReason={unavailableReason}
                />
              </div>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** Share and Write note carry equal, quiet weight: no primary styling. */
function PreviewAction({
  label,
  icon,
  onActivate,
  unavailableReason,
}: {
  label: string;
  icon: React.ReactNode;
  onActivate?: (trigger: HTMLButtonElement) => void;
  unavailableReason: string;
}) {
  return (
    <button
      type="button"
      disabled={!onActivate}
      onClick={(event) => onActivate?.(event.currentTarget)}
      className={cn(
        "inline-flex h-11 flex-col items-center justify-center gap-0.5 rounded-[8px] text-[12.5px] font-medium leading-tight text-foreground/85 cursor-pointer",
        "transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-default disabled:text-muted-foreground disabled:hover:bg-transparent",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35"
      )}
    >
      <span className="inline-flex items-center gap-1.5">{icon}{label}</span>
      {!onActivate && <span className="text-[11px] font-normal">{unavailableReason}</span>}
    </button>
  );
}
