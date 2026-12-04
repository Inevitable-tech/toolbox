"use client";

import * as React from "react";
import { githubCover, githubRepo } from "@/lib/github-repo";
import { screenshotPreviewState } from "@/lib/screenshot-preview";
import { cn } from "@/lib/utils";

export interface ToolBannerProps {
  name: string;
  domain: string;
  screenshotUrl?: string | null;
  canonicalUrl?: string;
  statusBadge?: React.ReactNode;
  size?: "card" | "detail";
  showTitleOverlay?: boolean;
  headingAs?: "h2" | "h3";
  /** "start" keeps the capture's top-left (logo, hero copy) when a taller frame crops it. */
  className?: string;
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
  screenshotUrl: requestedImage,
  canonicalUrl,
  statusBadge,
  size = "card",
  showTitleOverlay = true,
  headingAs = "h2",
  className,
}: ToolBannerProps) {
  const imgRef = React.useRef<HTMLImageElement>(null);
  const [checkedImage, setCheckedImage] = React.useState<{ url: string; state: "loaded" | "error" }>();
  const [failedCover, setFailedCover] = React.useState<string>();
  const repo = githubRepo(canonicalUrl ?? "");
  const fallback = repo ? githubCover(repo) : null;
  const screenshotUrl = requestedImage === failedCover && fallback !== requestedImage
    ? fallback : requestedImage;
  const imgState = checkedImage && checkedImage.url === screenshotUrl ? checkedImage.state : undefined;

  React.useEffect(() => {
    if (imgState === "error" && screenshotUrl && screenshotUrl === requestedImage && fallback !== screenshotUrl) {
      setFailedCover(screenshotUrl);
    }
  }, [imgState, screenshotUrl, requestedImage, fallback]);

  React.useEffect(() => {
    if (screenshotUrl && imgRef.current?.complete) {
      const image = imgRef.current;
      setCheckedImage({ url: screenshotUrl, state: image.naturalWidth ? screenshotPreviewState(image) : "error" });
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
      {!hasVisibleImage && (
        <div aria-hidden="true" className="absolute inset-0 bg-[url('/website-placeholder.webp')] bg-cover bg-center" />
      )}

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
          key={screenshotUrl}
          ref={imgRef}
          crossOrigin={screenshotUrl.startsWith("https://image.thum.io/") ? "anonymous" : undefined}
          src={screenshotUrl}
          referrerPolicy="no-referrer"
          alt={`${name} 官网封面`}
          loading={size === "detail" ? "eager" : "lazy"}
          decoding="async"
          onLoad={event => setCheckedImage({ url: screenshotUrl, state: screenshotPreviewState(event.currentTarget) })}
          onError={() => setCheckedImage({ url: screenshotUrl, state: "error" })}
          className={cn(
            "absolute inset-0 h-full w-full transition-opacity duration-200",
            screenshotUrl.startsWith("https://opengraph.githubassets.com/") ? "object-contain bg-white" : "object-cover",
            screenshotUrl.startsWith("/covers/") || screenshotUrl.startsWith("https://image.thum.io/") ? "object-top" : "object-center",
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
