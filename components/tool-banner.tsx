"use client";

import * as React from "react";
import { DitherSpecimenCanvas } from "@/components/dither-primitives";
import { isEmptyCapture } from "@/lib/screenshot-preview";
import { cn } from "@/lib/utils";

export interface ToolBannerProps {
  name: string;
  domain: string;
  screenshotUrl?: string | null;
  statusBadge?: React.ReactNode;
  size?: "card" | "detail";
  showTitleOverlay?: boolean;
  headingAs?: "h2" | "h3";
  /** "start" keeps the capture's top-left (logo, hero copy) when a taller frame crops it. */
  cropAnchor?: "default" | "start";
  className?: string;
}

function isDomainRedundantWithName(name: string, domain: string): boolean {
  const n = name.trim().toLowerCase().replace(/^www\./, "");
  const d = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!d) return true;
  return n === d || n.includes(d);
}

function previewState(image: HTMLImageElement) {
  if (!image.src.startsWith("https://image.thum.io/")) return "loaded";
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 180;
    canvas.height = 96;
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      if (isEmptyCapture(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height)) return "error";
    }
  } catch { /* Keep the preview if the browser disallows canvas inspection. */ }
  return "loaded";
}

export function ToolBanner({
  name,
  domain,
  screenshotUrl,
  statusBadge,
  size = "card",
  showTitleOverlay = true,
  headingAs = "h2",
  cropAnchor = "default",
  className,
}: ToolBannerProps) {
  const imgRef = React.useRef<HTMLImageElement>(null);
  const [imgState, setImgState] = React.useState<"loading" | "loaded" | "error">(
    screenshotUrl ? "loading" : "error"
  );

  React.useEffect(() => {
    if (!screenshotUrl) {
      setImgState("error");
      return;
    }
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setImgState(previewState(imgRef.current));
    } else {
      setImgState("loading");
    }
  }, [screenshotUrl]);

  const hasVisibleImage = Boolean(screenshotUrl) && imgState === "loaded";
  const showFallbackDomainChip =
    (!screenshotUrl || imgState === "error") &&
    showTitleOverlay &&
    Boolean(domain) &&
    !isDomainRedundantWithName(name, domain);
  const HeadingTag = headingAs;

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden select-none border-b border-border bg-[#e7edf6]",
        "aspect-[15/8]",
        className
      )}
    >
      {/* Real 4x4 Bayer ordered-dither fallback specimen plate (Prussian ink + Risograph Cobalt) */}
      <DitherSpecimenCanvas
        seed={domain || name}
        size={size}
        className="absolute inset-0 h-full w-full"
      />

      {/* Quiet domain label only when screenshot is absent/failed and distinct from card title */}
      {showFallbackDomainChip && (
        <div className="pointer-events-none absolute left-3.5 top-3 z-[2]">
          <span className="inline-block max-w-[200px] truncate rounded-[4px] border border-foreground/15 bg-card/90 px-2 py-0.5 font-mono text-[10.5px] text-foreground/75 shadow-[0_1px_0_rgba(15,23,38,0.05)]">
            {domain}
          </span>
        </div>
      )}

      {/* Website first-screen screenshot */}
      {screenshotUrl && imgState !== "error" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          ref={imgRef}
          crossOrigin={screenshotUrl.startsWith("https://image.thum.io/") ? "anonymous" : undefined}
          src={screenshotUrl}
          alt={`${name} 官网封面`}
          loading={size === "detail" ? "eager" : "lazy"}
          decoding="async"
          onLoad={event => setImgState(previewState(event.currentTarget))}
          onError={() => setImgState("error")}
          className={cn(
            "absolute inset-0 h-full w-full transition-opacity duration-200",
            screenshotUrl.startsWith("https://opengraph.githubassets.com/") ? "object-contain bg-white" : "object-cover",
            cropAnchor === "start"
              ? "object-left-top"
              : screenshotUrl.startsWith("https://image.thum.io/") ? "object-top" : "object-center",
            imgState === "loaded" ? "opacity-100" : "opacity-0"
          )}
        />
      )}

      {/* Subtle inner frame hairline so pure-white screenshots stay crisply bounded */}
      {hasVisibleImage && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-[3] ring-1 ring-inset ring-[#0f1726]/[0.06]"
        />
      )}

      {/* Subtle status chip (top-right, only for active enrichment / offline pending states) */}
      {statusBadge && (
        <div className="absolute right-2.5 top-2.5 z-10">{statusBadge}</div>
      )}

      {/* Card bottom legible scrim + overlaid title (detail pages render title cleanly below banner) */}
      {showTitleOverlay && (
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 z-[5] flex items-end px-3.5 pb-2.5 pt-7",
            hasVisibleImage
              ? "bg-gradient-to-t from-[#0f1726]/88 via-[#0f1726]/52 via-[48%] to-transparent"
              : "bg-gradient-to-t from-[#f1f4f8]/96 via-[#f1f4f8]/72 via-[55%] to-transparent"
          )}
        >
          <div className="min-w-0 flex-1">
            <HeadingTag
              title={name}
              className={cn(
                "truncate leading-snug",
                size === "detail"
                  ? "font-editorial text-[24px] sm:text-[28px] font-medium tracking-[-0.02em]"
                  : "text-[14.5px] sm:text-[15px] font-semibold tracking-[-0.018em]",
                hasVisibleImage
                  ? "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]"
                  : "text-foreground"
              )}
            >
              {name}
            </HeadingTag>
          </div>
        </div>
      )}
    </div>
  );
}
