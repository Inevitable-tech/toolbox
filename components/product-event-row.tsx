"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronRight, ExternalLink } from "lucide-react";
import { useToolbox } from "@/components/providers/toolbox-provider";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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

function EventLink({ url, onClick, children }: {
  url: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={onClick}
      className="touch-hit inline-flex items-center gap-1 font-medium text-foreground/80 underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
    >
      {children}
      <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-70" />
    </a>
  );
}

function EventImage({ src, alt }: { src: string; alt: string }) {
  const [loaded, setLoaded] = React.useState(false);
  const [failed, setFailed] = React.useState(false);
  return (
    <div className="relative aspect-video max-h-72 w-full">
      {!loaded && !failed && (
        <div aria-hidden="true" className="absolute inset-0 rounded-[8px] bg-[var(--surface-tint)]" />
      )}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        referrerPolicy="no-referrer"
        ref={(image) => { if (image?.complete && image.naturalWidth) setLoaded(true); }}
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={cn(
          "absolute left-0 top-0 max-h-full max-w-full rounded-[8px] border border-border/80 bg-[var(--surface-tint)] object-contain motion-safe:transition-opacity",
          !loaded && !failed && "opacity-0",
        )}
      />
    </div>
  );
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

  const demo = safeUrl(event.demo);
  const summary = plain(event.summary);
  const changes = event.changes || [];
  const showSummary = summary && summary !== title && !changes.includes(summary);
  const details = (showSummary || changes.length > 0 || video || image || demo) ? (
    <div className="space-y-3">
      {showSummary && <p className="text-[13px] leading-relaxed text-muted-foreground">{summary}</p>}
      {changes.length > 0 && (
        <div className="space-y-1">
          <p className="text-[13px] font-semibold">变更记录</p>
          <ul className="list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-foreground/85">
            {changes.map(change => <li key={change}>{change}</li>)}
          </ul>
        </div>
      )}
      {image && <EventImage key={image} src={image} alt={headline} />}
      {video && (
        <video
          controls
          preload="none"
          poster={poster}
          src={video}
          className="block aspect-video w-full max-h-72 rounded-[8px] border border-border/80 bg-[var(--surface-tint)] object-contain"
        />
      )}
      {video && <EventLink url={video}>打开演示视频</EventLink>}
      {demo && demo !== video && <EventLink url={demo}>打开演示</EventLink>}
    </div>
  ) : null;
  const sourceLinks = sources.map(src => (
    <React.Fragment key={src.url}>
      {isDetail && <span aria-hidden="true">·</span>}
      <EventLink url={src.url} onClick={recordOpen}>
        公告原文 · {new URL(src.url).hostname.replace(/^www\./, "")}
      </EventLink>
    </React.Fragment>
  ));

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
          <Dialog>
            <DialogTrigger asChild>
              <button
                type="button"
                className="flex w-full items-start justify-between gap-2 text-left transition-colors hover:text-[var(--brand-ink)]"
              >
                <span>{headline}</span>
                <ChevronRight aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </DialogTrigger>
            <DialogContent className="max-h-[85dvh] max-w-xl overflow-y-auto">
              <div className="space-y-1 pr-7">
                <DialogTitle className="break-words text-[18px]">{headline}</DialogTitle>
                <DialogDescription>
                  {[event.releaseTitle || event.version, formatEventTimeLabel(event)].filter(Boolean).join(" · ")}
                </DialogDescription>
              </div>
              {details || <p className="text-[13px] text-muted-foreground">暂无详细变更记录。</p>}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px]">
                {sourceLinks}
                <Link href={href} className="touch-hit inline-flex items-center font-medium underline underline-offset-2">
                  工具动态
                </Link>
              </div>
            </DialogContent>
          </Dialog>
        ) : (
          headline
        )}
      </HeadingTag>

      {isDetail ? details : showSummary && (
        <p className="line-clamp-2 text-[13px] leading-relaxed text-muted-foreground">{summary}</p>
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

        {(showToolName || event.readers != null) && (
          <>
            {isDetail && <span aria-hidden="true">·</span>}
            <span className={cn("inline-flex gap-1 font-mono tabular-nums", event.readers == null && "invisible")}>
              <span className="min-w-[4ch] text-right">{event.readers ?? 0}</span>
              人打开原文
            </span>
          </>
        )}

        {sourceLinks}
      </div>
    </article>
  );
}
