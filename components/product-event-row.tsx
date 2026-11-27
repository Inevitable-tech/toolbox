"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowUpRight, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import type { ProductEvent } from "@/lib/types";
import { cn, formatZhDate } from "@/lib/utils";

interface ProductEventRowProps {
  event: ProductEvent;
  showToolName?: boolean;
  highlighted?: boolean;
}

export function formatEventTimeLabel(event: ProductEvent): string {
  if (event.timePrecision === "occurred" && event.occurredAt) {
    return formatZhDate(event.occurredAt);
  }
  if (event.timePrecision === "reported") {
    const raw = event.reportedAt ?? event.occurredAt ?? event.discoveredAt;
    return `报道于 ${formatZhDate(raw)}`;
  }
  const raw = event.discoveredAt ?? event.reportedAt ?? event.occurredAt;
  return `发现于 ${formatZhDate(raw)}`;
}

export function ProductEventRow({
  event,
  showToolName = false,
  highlighted = false,
}: ProductEventRowProps) {
  const timeLabel = formatEventTimeLabel(event);
  const typeLabel = event.type === "feature" ? "新功能" : "一般更新";
  const targetHref = `/tools/${encodeURIComponent(event.toolId)}?event=${encodeURIComponent(
    event.id
  )}#event-${encodeURIComponent(event.id)}`;

  return (
    <div
      id={`event-${event.id}`}
      className={cn(
        "group relative flex flex-col gap-2 rounded-[7px] px-3 py-3 transition-colors hover:bg-[var(--surface-tint)] sm:flex-row sm:items-baseline sm:justify-between sm:gap-4",
        highlighted && "event-highlight"
      )}
    >
      <div className="flex flex-col gap-1.5 sm:flex-row sm:items-baseline sm:gap-3.5 min-w-0 flex-1">
        {/* Monospace Date Ledger Column */}
        <span className="shrink-0 font-mono text-[11.5px] tabular-nums text-muted-foreground sm:w-[116px]">
          {timeLabel}
        </span>

        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1 min-w-0 flex-1">
          {/* Product update badge — strictly feature (vermilion) or general update (ink-muted) */}
          <Badge
            variant={event.type === "feature" ? "brand" : "secondary"}
            className="shrink-0"
          >
            {typeLabel}
          </Badge>

          {event.isBackfill && (
            <Badge variant="outline" className="shrink-0 text-muted-foreground">
              历史补录
            </Badge>
          )}

          {event.version && (
            <span className="shrink-0 rounded-[4px] border border-border bg-[var(--surface-tint)] px-1.5 py-0.5 font-mono text-[11px] text-foreground/85">
              {event.version}
            </span>
          )}

          {/* Tool name in feed mode */}
          {showToolName && event.toolName && (
            <Link
              href={targetHref}
              className="shrink-0 text-[13.5px] font-semibold text-foreground transition-colors hover:text-[var(--brand-ink)]"
            >
              {event.toolName}
            </Link>
          )}

          {/* Event summary */}
          {showToolName ? (
            <Link
              href={targetHref}
              className="basis-full sm:basis-auto min-w-0 sm:flex-1 text-[13.5px] leading-relaxed text-foreground/85 transition-colors group-hover:text-foreground"
            >
              {event.title && event.title !== event.summary ? (
                <>
                  <span className="font-medium text-foreground">{event.title}</span>
                  <span className="mx-1.5 text-muted-foreground">—</span>
                  <span>{event.summary}</span>
                </>
              ) : (
                event.summary
              )}
            </Link>
          ) : (
            <p className="basis-full sm:basis-auto min-w-0 sm:flex-1 text-[13.5px] leading-relaxed text-foreground">
              {event.title && event.title !== event.summary ? (
                <>
                  <span className="font-medium">{event.title}</span>
                  <span className="mx-1.5 text-muted-foreground">—</span>
                  <span className="text-foreground/85">{event.summary}</span>
                </>
              ) : (
                event.summary
              )}
            </p>
          )}
        </div>
      </div>

      {/* Original announcement / release links */}
      <div className="flex shrink-0 items-center gap-2.5 self-end sm:self-baseline text-[12px]">
        {event.sources.map((src, idx) => (
          <a
            key={`${src.url}-${idx}`}
            href={src.url}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="inline-flex items-center gap-1 text-muted-foreground transition-colors hover:text-[var(--brand-ink)]"
          >
            <span>
              {src.label || (event.sources.length > 1 ? `来源 ${idx + 1}` : "公告原文")}
            </span>
            <ExternalLink className="h-3 w-3 opacity-65" />
          </a>
        ))}

        {showToolName && (
          <Link
            href={targetHref}
            className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground"
            title="定位到工具详情"
          >
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        )}
      </div>
    </div>
  );
}
