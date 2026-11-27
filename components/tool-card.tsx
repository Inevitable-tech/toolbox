"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, ExternalLink, RefreshCw } from "lucide-react";
import { ToolBanner } from "@/components/tool-banner";
import { Badge } from "@/components/ui/badge";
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
          资料待补全
        </Badge>
      );
    }
    return null;
  };

  const renderCommunityMetric = () => {
    const { status, positiveRate, sampleCount } = tool.community;

    if (status === "ready" && positiveRate !== null) {
      const toneClass =
        positiveRate >= 65
          ? "text-[var(--positive)]"
          : positiveRate >= 45
            ? "text-foreground"
            : "text-[var(--negative)]";

      const dotClass =
        positiveRate >= 65
          ? "bg-[var(--positive)]"
          : positiveRate >= 45
            ? "bg-foreground/70"
            : "bg-[var(--negative)]";

      return (
        <div className="flex items-center gap-2 text-[12.5px]">
          <span
            aria-hidden="true"
            className={cn("h-1.5 w-1.5 rounded-[1px] shrink-0", dotClass)}
          />
          <span className="text-muted-foreground">社区好评率</span>
          <span className={cn("font-mono text-[13px] font-semibold tabular-nums", toneClass)}>
            {formatPercent(positiveRate)}
          </span>
        </div>
      );
    }

    if (status === "insufficient") {
      return (
        <div className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
          <span>社区评价</span>
          <span className="rounded-[4px] border border-border bg-[var(--surface-tint)] px-1.5 py-0.5 text-[11px] font-medium text-foreground/80">
            样本不足{sampleCount > 0 ? `（${sampleCount} 人）` : ""}
          </span>
        </div>
      );
    }

    if (status === "no_results") {
      return (
        <div className="text-[12px] text-muted-foreground">
          社区评价 · 暂无公开反馈
        </div>
      );
    }

    if (status === "source_error") {
      return (
        <div className="text-[12px] text-[var(--warning)]">社区评价 · 来源访问受限</div>
      );
    }

    return (
      <div className="text-[12px] text-muted-foreground">社区评价 · 待采集</div>
    );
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

  return (
    <article className="linear-card linear-card-interactive group flex flex-col overflow-hidden rounded-[10px]">
      {/* Top Banner + Overlaid Title */}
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
          onClick={onBeforeNavigate}
          className="block focus-visible:outline-none"
        >
          <ToolBanner
            name={tool.name}
            domain={tool.domain}
            screenshotUrl={tool.screenshotUrl}
            statusBadge={renderStatusChip()}
          />
        </Link>
      )}

      {/* Minimalist Specimen Card Footer: Positive Rate + Verified Links + 查看详情 */}
      <div className="flex flex-1 flex-col justify-between gap-2.5 px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          {renderCommunityMetric()}
          {tool.enrichmentStatus === "failed" && onRetryEnrichment && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onRetryEnrichment(tool);
              }}
              className="inline-flex items-center gap-1 rounded-[5px] border border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-foreground/50 hover:bg-secondary hover:text-foreground cursor-pointer"
              title="重试补全卡片资料"
            >
              <RefreshCw className="h-3 w-3" />
              <span>重试</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-border/80 pt-2.5 text-[12px]">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap text-muted-foreground">
            {verifiedLinks.length > 0 ? (
              verifiedLinks.map((item, idx) => (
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
                    className="inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span>{item.label}</span>
                    <ExternalLink className="h-2.5 w-2.5 opacity-60" />
                  </a>
                </React.Fragment>
              ))
            ) : (
              <span className="font-mono text-[11px] text-muted-foreground truncate">
                {tool.domain}
              </span>
            )}
          </div>

          {tool.offlinePending ? (
            <span className="shrink-0 text-[12px] text-muted-foreground">
              联网后查看详情
            </span>
          ) : (
            <Link
              href={detailHref}
              onClick={onBeforeNavigate}
              className="inline-flex shrink-0 items-center gap-1 font-medium text-foreground transition-colors group-hover:text-[var(--brand-ink)]"
            >
              <span>查看详情</span>
              <ArrowRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:translate-x-0.5" />
            </Link>
          )}
        </div>
      </div>
    </article>
  );
}
