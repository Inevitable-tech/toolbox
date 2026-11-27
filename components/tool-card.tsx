"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw } from "lucide-react";
import { ToolBanner } from "@/components/tool-banner";
import { Badge } from "@/components/ui/badge";
import type { ToolSummary } from "@/lib/types";
import { trafficLabel, trafficMetric, type TrafficSort } from "@/lib/traffic";

interface ToolCardProps {
  tool: ToolSummary;
  sort?: TrafficSort | "default";
  onBeforeNavigate?: () => void;
  onRetryEnrichment?: (tool: ToolSummary) => void;
}

export function ToolCard({
  tool,
  sort,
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
          补全失败
        </Badge>
      );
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

  let metricLabel = trafficLabel(tool.traffic);
  if (sort === "pages" || sort === "bounce") {
    const value = trafficMetric(tool.traffic, sort);
    const label = sort === "pages" ? "每次访问页数" : "跳出率";
    metricLabel = value === null ? label + "暂无数据" :
      tool.traffic?.snapshotMonth + " " + label + " " +
      (sort === "pages" ? value.toFixed(2) : (value * 100).toFixed(1) + "%");
  }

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
          onClick={onBeforeNavigate}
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
          <span className="text-[11.5px] text-muted-foreground">
            {tool.offlinePending ? "联网后同步" : metricLabel}
          </span>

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
