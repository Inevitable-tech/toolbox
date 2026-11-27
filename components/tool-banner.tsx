"use client";

import * as React from "react";
import { DitherSpecimenCanvas } from "@/components/dither-primitives";
import { TOOL_HERO_ART_ATTR, TOOL_HERO_TRANSITION_NAME } from "@/lib/motion/view-transition";
import { cn } from "@/lib/utils";

export interface ToolBannerProps {
  name: string;
  domain: string;
  screenshotUrl?: string | null;
  statusBadge?: React.ReactNode;
  aspectClassName?: string;
  size?: "card" | "detail";
  showTitleOverlay?: boolean;
  className?: string;
  /** Detail hero only: names the artwork layer as the card -> detail morph target. */
  heroTransitionId?: string;
}

function isDomainRedundantWithName(name: string, domain: string): boolean {
  const n = name.trim().toLowerCase().replace(/^www\./, "");
  const d = domain.trim().toLowerCase().replace(/^www\./, "");
  if (!d) return true;
  return n === d || n.includes(d);
}

export function ToolBanner({
  name,
  domain,
  screenshotUrl,
  statusBadge,
  aspectClassName = "aspect-[16/9]",
  size = "card",
  showTitleOverlay = true,
  className,
  heroTransitionId,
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
      setImgState("loaded");
    } else {
      setImgState("loading");
    }
  }, [screenshotUrl]);

  const hasVisibleImage = Boolean(screenshotUrl) && imgState === "loaded";
  const showFallbackDomainChip =
    !hasVisibleImage &&
    showTitleOverlay &&
    Boolean(domain) &&
    !isDomainRedundantWithName(name, domain);

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden select-none border-b border-border bg-[#e7edf6]",
        aspectClassName,
        className
      )}
    >
      {/* Artwork layer only (dither plate + screenshot). Overlays stay outside so the
          card -> detail morph never stretches or ghosts text. */}
      <div
        {...{ [TOOL_HERO_ART_ATTR]: heroTransitionId ?? "" }}
        className="tool-hero-art absolute inset-0"
        style={heroTransitionId ? { viewTransitionName: TOOL_HERO_TRANSITION_NAME } : undefined}
      >
        {/* Real 4x4 Bayer ordered-dither fallback specimen plate (Prussian ink + Risograph Cobalt) */}
        <DitherSpecimenCanvas
          seed={domain || name}
          size={size}
          className="absolute inset-0 h-full w-full"
        />
        {/* Website first-screen screenshot */}
        {screenshotUrl && imgState !== "error" && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            ref={imgRef}
            src={screenshotUrl}
            alt={`${name} 官网首屏`}
            loading="lazy"
            decoding="async"
            onLoad={() => setImgState("loaded")}
            onError={() => setImgState("error")}
            className={cn(
              "absolute inset-0 h-full w-full object-cover object-top transition-opacity duration-200",
              imgState === "loaded" ? "opacity-100" : "opacity-0"
            )}
          />
        )}
      </div>

      {/* Quiet domain label only when distinct from card title */}
      {showFallbackDomainChip && (
        <div className="pointer-events-none absolute left-3.5 top-3 z-[2]">
          <span className="inline-block max-w-[200px] truncate rounded-[4px] border border-foreground/15 bg-card/90 px-2 py-0.5 font-mono text-[10.5px] text-foreground/75 shadow-[0_1px_0_rgba(15,23,38,0.05)]">
            {domain}
          </span>
        </div>
      )}

      {/* Subtle status chip (top-right, only for active enrichment / offline pending states) */}
      {statusBadge && (
        <div className="absolute right-2.5 top-2.5 z-10">{statusBadge}</div>
      )}

      {/* Card bottom legible scrim + overlaid title (detail pages render title cleanly below banner) */}
      {showTitleOverlay && (
        <div
          className={cn(
            "absolute inset-x-0 bottom-0 z-[5] flex items-end px-4 pb-3 pt-12",
            hasVisibleImage
              ? "bg-gradient-to-t from-[#0f1726]/86 via-[#0f1726]/42 to-transparent"
              : "bg-gradient-to-t from-[#f1f4f8]/96 via-[#f1f4f8]/68 to-transparent"
          )}
        >
          <div className="min-w-0 flex-1">
            <h3
              className={cn(
                "truncate leading-snug",
                size === "detail"
                  ? "font-editorial text-[24px] sm:text-[28px] font-medium tracking-[-0.02em]"
                  : "text-[15px] font-semibold tracking-[-0.018em]",
                hasVisibleImage
                  ? "text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.5)]"
                  : "text-foreground"
              )}
            >
              {name}
            </h3>
          </div>
        </div>
      )}
    </div>
  );
}
