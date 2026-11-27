"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, RefreshCw } from "lucide-react";
import { ToolBanner } from "@/components/tool-banner";
import { Badge } from "@/components/ui/badge";
import { morphToDetail, shouldMorphToDetail } from "@/lib/motion/view-transition";
import type { ToolSummary } from "@/lib/types";
import { cn, formatPercent } from "@/lib/utils";

interface ToolCardProps {
  tool: ToolSummary;
  onBeforeNavigate?: () => void;
  onRetryEnrichment?: (tool: ToolSummary) => void;
}

export function ToolCard({
  tool,
  onBeforeNavigate,
  onRetryEnrichment,
}: ToolCardProps) {
  const router = useRouter();
  const detailHref = tool.offlinePending ? "#" : `/tools/${encodeURIComponent(tool.id)}`;

  const renderStatusChip = () => {
    if (tool.offlinePending) {
      return <Badge variant="brand">待同步</Badge>;
    }
    if (tool.enrichmentStatus === "pending" || tool.enrichmentStatus === "enriching") {
      return (
        <Badge variant="outline" className="bg-card/95 backdrop-blur-xs">
          补全中
        </Badge>
      );
    }
    if (tool.enrichmentStatus === "failed") {
      return (
        <Badge variant="warning" className="bg-[var(--warning-soft)]/95">
          补全失败
        </Badge>
      );
    }
    return null;
  };

  const renderCommunitySignal = () => {
    const {
      status,
      positiveRate,
      sampleCount,
      mixedCount = 0,
      negativeCount = 0,
      neutralCount = 0,
    } = tool.community;

    if (status === "ready" && sampleCount > 0) {
      if (positiveRate !== null && positiveRate > 0) {
        const toneClass =
          positiveRate >= 65
            ? "text-[var(--positive)]"
            : positiveRate >= 45
              ? "text-foreground"
              : "text-[var(--warning)]";

        const dotClass =
          positiveRate >= 65
            ? "bg-[var(--positive)]"
            : positiveRate >= 45
              ? "bg-foreground/70"
              : "bg-[var(--warning)]";

        return (
          <span
            className="inline-flex items-center gap-1.5 text-[12px] min-w-0 truncate"
            title="仅统计收录样本"
          >
            <span
              aria-hidden="true"
              className={cn("h-1.5 w-1.5 rounded-[1px] shrink-0", dotClass)}
            />
            <span className="font-mono text-[12px] font-medium text-foreground tabular-nums">
              {sampleCount} 样本
            </span>
            <span className="text-muted-foreground">·</span>
            <span className={cn("font-mono text-[12px] font-semibold tabular-nums", toneClass)}>
              纯好评 {formatPercent(positiveRate)}
            </span>
          </span>
        );
      }

      // Avoid misleading red "0% 好评" when mixed/neutral feedback exists
      const parts: string[] = [];
      if (mixedCount > 0) parts.push(`并存 ${mixedCount}`);
      if (neutralCount > 0) parts.push(`中性 ${neutralCount}`);
      if (negativeCount > 0) parts.push(`负面 ${negativeCount}`);
      const splitLabel = parts.length > 0 ? parts.join(" · ") : "纯好评 0%";

      return (
        <span
          className="inline-flex items-center gap-1.5 text-[11.5px] min-w-0 truncate"
          title="仅统计收录样本，不代表整体口碑"
        >
          <span
            aria-hidden="true"
            className={cn(
              "h-1.5 w-1.5 rounded-[1px] shrink-0",
              mixedCount > 0 || neutralCount > 0
                ? "bg-[var(--warning)]"
                : "bg-[var(--negative)]"
            )}
          />
          <span className="font-mono font-medium text-foreground tabular-nums">
            {sampleCount} 样本
          </span>
          <span className="text-muted-foreground">·</span>
          <span className="font-mono text-muted-foreground tabular-nums truncate">
            {splitLabel}
          </span>
        </span>
      );
    }

    if (status === "insufficient" && sampleCount > 0) {
      return (
        <span className="inline-flex items-center gap-1 font-mono text-[11.5px] text-muted-foreground tabular-nums">
          <span>{sampleCount} 位样本</span>
        </span>
      );
    }

    if (status === "source_error") {
      return <span className="text-[11.5px] text-[var(--warning)]">评价源受限</span>;
    }

    return null;
  };

  const verifiedLinks: Array<{ label: string; href: string }> = [];
  if (tool.links.website) {
    verifiedLinks.push({ label: "官网", href: tool.links.website });
  }
  if (tool.links.github) {
    verifiedLinks.push({
      label: tool.links.repoOnly ? "仓库" : "GitHub",
      href: tool.links.github,
    });
  }
  if (tool.links.x) {
    verifiedLinks.push({ label: "X", href: tool.links.x });
  }

  const communitySignal = renderCommunitySignal();
  const showRetry = tool.enrichmentStatus === "failed" && Boolean(onRetryEnrichment);

  return (
    <article className="linear-card linear-card-interactive group flex flex-col overflow-hidden rounded-[10px]">
      {/* Clickable Top Banner + Overlaid Title */}
      {tool.offlinePending ? (
        <div className="block">
          <ToolBanner
            name={tool.name}
            domain={tool.domain}
            screenshotUrl={tool.screenshotUrl}
            statusBadge={renderStatusChip()}
          />
        </div>
      ) : (
        <Link
          href={detailHref}
          onClick={(event) => {
            onBeforeNavigate?.();
            if (!shouldMorphToDetail(event)) return;
            event.preventDefault();
            morphToDetail(() => router.push(detailHref), event.currentTarget, tool.id);
          }}
          aria-label={`查看 ${tool.name} 详情`}
          className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand)]"
        >
          <ToolBanner
            name={tool.name}
            domain={tool.domain}
            screenshotUrl={tool.screenshotUrl}
            statusBadge={renderStatusChip()}
          />
        </Link>
      )}

      {/* Single-Row Structured Specimen Footer */}
      <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 text-[12px]">
        <div className="flex items-center gap-2 min-w-0">
          {communitySignal ??
            (tool.offlinePending ? (
              <span className="text-[11.5px] text-muted-foreground">联网后同步</span>
            ) : (
              <span className="font-mono text-[11.5px] text-muted-foreground truncate">
                {tool.domain}
              </span>
            ))}

          {showRetry && onRetryEnrichment && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRetryEnrichment(tool);
              }}
              className="inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-[var(--brand)] hover:text-foreground cursor-pointer"
              title="重试补全"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          )}
        </div>

        {verifiedLinks.length > 0 && (
          <div className="flex items-center gap-1.5 shrink-0 text-muted-foreground">
            {verifiedLinks.map((item, idx) => (
              <React.Fragment key={item.label}>
                {idx > 0 && (
                  <span aria-hidden="true" className="text-[var(--border-strong)] select-none">
                    /
                  </span>
                )}
                <a
                  href={item.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-[var(--brand-ink)]"
                >
                  <span>{item.label}</span>
                  <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                </a>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
