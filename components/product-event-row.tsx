"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Badge } from "@/components/ui/badge";
import type { ProductEvent } from "@/lib/types";
import { canonicalizeUrl } from "@/lib/url-parser";
import { cn, formatZhDate } from "@/lib/utils";

function safeUrl(raw?: string | null) {
  return raw && /^https?:\/\//i.test(raw) && canonicalizeUrl(raw).canonicalUrl ? raw : undefined;
}

function plain(text?: string | null) {
  return (text || "")
    .replace(/!?(?:\[([^\]]+)\])\([^)]+\)/g, "$1")
    .replace(/\*\*|__|<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatEventTimeLabel(event: ProductEvent) {
  if (event.timePrecision === "occurred" && event.occurredAt) return "发布于 " + formatZhDate(event.occurredAt);
  if (event.timePrecision === "reported" && event.reportedAt) return "报道于 " + formatZhDate(event.reportedAt);
  return event.discoveredAt ? "发现于 " + formatZhDate(event.discoveredAt) : "日期未知";
}

const BRAND_OVERRIDES: Record<string, string> = {
  "dub.co": "Dub",
  "temporal.io": "Temporal",
  "scale.com": "Scale AI",
  "signoz.io": "SigNoz",
  "middleware.io": "Middleware",
};

const GENERIC_DOC_TITLES = new Set([
  "overview",
  "home",
  "docs",
  "documentation",
  "welcome",
  "index",
  "readme",
  "getting started",
  "introduction",
  "changelog",
  "blog",
]);

function deriveEventBrand(toolName: string, domain?: string): string {
  const cleanDomain = (domain || "").replace(/^www\./, "").toLowerCase();
  if (cleanDomain && BRAND_OVERRIDES[cleanDomain]) {
    return BRAND_OVERRIDES[cleanDomain];
  }
  const normalizedName = toolName.trim();
  const isUsableName =
    normalizedName.length > 0 &&
    normalizedName.length <= 28 &&
    !/[|—:]/.test(normalizedName) &&
    !GENERIC_DOC_TITLES.has(normalizedName.toLowerCase());
  if (isUsableName) return normalizedName;
  return cleanDomain || "";
}

function titleMentionsDomainStem(title: string, domain?: string): boolean {
  if (!domain) return false;
  const stem = domain
    .replace(/^www\./, "")
    .split(".")[0]
    ?.toLowerCase();
  return Boolean(stem && stem.length >= 3 && title.toLowerCase().includes(stem));
}

export function ProductEventRow({
  event,
  showToolName = false,
  highlighted = false,
  headingLevel = 3,
  variant = "default",
  trackOpen = true,
}: {
  event: ProductEvent;
  showToolName?: boolean;
  highlighted?: boolean;
  headingLevel?: 2 | 3;
  variant?: "default" | "detail";
  trackOpen?: boolean;
}) {
  const { user } = useToolbox();
  const sources = (event.sources || []).filter((src) => safeUrl(src?.url));
  const domain =
    event.toolDomain ||
    (sources[0] && new URL(sources[0].url).hostname.replace(/^www\./, ""));
  const name = plain(event.toolName);
  const brand = deriveEventBrand(name, domain);
  const title = plain(event.title || event.summary);
  const shouldPrependBrand =
    showToolName &&
    Boolean(brand) &&
    !title.toLowerCase().includes(brand.toLowerCase()) &&
    !titleMentionsDomainStem(title, domain);
  const headline = shouldPrependBrand ? `${brand} ${title}` : title;
  const href = `/tools/${encodeURIComponent(event.toolId)}?event=${encodeURIComponent(event.id)}#event-${encodeURIComponent(event.id)}`;
  const video = safeUrl(event.video);
  const image = safeUrl(event.image);
  const poster = safeUrl(event.poster);
  const HeadingTag = headingLevel === 2 ? "h2" : "h3";

  function recordOpen() {
    if (trackOpen && user) {
      void fetch(`/api/feed/${encodeURIComponent(event.id)}/open`, {
        method: "POST",
        headers: { "X-Toolbox-Account": user.id },
        keepalive: true,
      }).catch(() => {});
    }
  }

  const isDetail = variant === "detail";

  return (
    <article
      id={`event-${event.id}`}
      className={cn(
        "min-w-0 space-y-2 rounded-[8px] transition-colors",
        isDetail ? "px-2 py-3.5 first:pt-1 last:pb-1" : "px-3 py-4 space-y-2.5",
        highlighted && "event-highlight"
      )}
    >
      <HeadingTag className="break-words text-[15px] sm:text-[15.5px] font-semibold leading-snug tracking-[-0.014em] text-foreground">
        {showToolName ? (
          <Link
            href={href}
            className="transition-colors hover:text-[var(--brand-ink)]"
          >
            {headline}
          </Link>
        ) : (
          headline
        )}
      </HeadingTag>

      {event.summary && plain(event.summary) !== title && (
        <p className="text-[13px] leading-[1.6] text-muted-foreground">
          {plain(event.summary)}
        </p>
      )}

      {video ? (
        <div className="space-y-1.5">
          <video
            controls
            preload="none"
            poster={poster}
            src={video}
            className="max-h-72 max-w-full rounded-[8px] border border-border/80 bg-[var(--surface-tint)]"
          />
          <div>
            <a
              href={video}
              target="_blank"
              rel="noopener noreferrer"
              className="touch-hit inline-flex items-center gap-1 text-[12px] text-muted-foreground underline underline-offset-2 transition-colors hover:text-[var(--brand-ink)]"
            >
              <span>打开演示视频</span>
              <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>
      ) : (
        image && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={image}
            alt={headline}
            loading="lazy"
            referrerPolicy="no-referrer"
            className="max-h-72 max-w-full rounded-[8px] border border-border/80 bg-[var(--surface-tint)] object-contain"
          />
        )
      )}

      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11.5px] text-muted-foreground">
        {isDetail ? (
          <>
            <span
              className={cn(
                "font-medium",
                event.type === "feature" ? "text-[var(--brand-ink)]" : "text-foreground/75"
              )}
            >
              {event.type === "feature" ? "新功能" : "更新"}
            </span>
            {event.version && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono text-foreground/80">{event.version}</span>
              </>
            )}
            <span aria-hidden="true">·</span>
            <span className="font-mono tabular-nums">{formatEventTimeLabel(event)}</span>
            {event.isBackfill && (
              <>
                <span aria-hidden="true">·</span>
                <span>历史补录</span>
              </>
            )}
          </>
        ) : (
          <>
            <Badge
              variant={event.type === "feature" ? "brand" : "secondary"}
              className="text-[10.5px] px-1.5 py-0"
            >
              {event.type === "feature" ? "新功能" : "更新"}
            </Badge>

            {event.version && (
              <Badge variant="outline" className="font-mono text-[10.5px] px-1.5 py-0">
                {event.version}
              </Badge>
            )}

            <span className="font-mono tabular-nums">{formatEventTimeLabel(event)}</span>

            {event.isBackfill && (
              <Badge variant="muted" className="text-[10.5px] px-1.5 py-0">
                历史补录
              </Badge>
            )}
          </>
        )}

        {event.readers != null && (
          <>
            {isDetail && <span aria-hidden="true">·</span>}
            <span className="font-mono tabular-nums">{event.readers} 人打开原文</span>
          </>
        )}

        {sources.map((src) => {
          const host = new URL(src.url).hostname.replace(/^www\./, "");
          return (
            <React.Fragment key={src.url}>
              {isDetail && <span aria-hidden="true">·</span>}
              <a
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                onClick={recordOpen}
                className="touch-hit inline-flex items-center gap-1 font-medium text-foreground/80 underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
              >
                <span>公告原文 · {host}</span>
                <ExternalLink aria-hidden="true" className="h-2.5 w-2.5 opacity-65" />
              </a>
            </React.Fragment>
          );
        })}
      </div>
    </article>
  );
}
