"use client";

import * as React from "react";
import Link from "next/link";
import { ExternalLink, RefreshCw } from "lucide-react";
import { PROMPT_CATEGORIES } from "@/lib/prompts";
import { xPostId } from "@/lib/x-post";
import { ToolBanner } from "@/components/tool-banner";
import { Skeleton } from "@/components/ui/skeleton";
import { StateButton } from "@/components/ui/state-button";
import { Badge } from "@/components/ui/badge";
import type { ToolSummary } from "@/lib/types";
import { trafficLabel, trafficMetric, type TrafficSort } from "@/lib/traffic";
import { cn } from "@/lib/utils";

interface ToolCardProps {
  tool: ToolSummary;
  sort?: TrafficSort | "default";
  isOnline?: boolean;
  retrying?: boolean;
  onBeforeNavigate?: () => void;
  onRetryEnrichment?: (tool: ToolSummary) => void;
}

function isDomainRedundantWithName(name: string, domain: string): boolean {
  const n = name.trim().toLowerCase().replace(/^www\./, "");
  const d = domain.trim().toLowerCase().replace(/^www\./, "");
  return !d || n === d || n.includes(d);
}

export function ToolCard({
  tool,
  sort,
  isOnline = true,
  retrying = false,
  onBeforeNavigate,
  onRetryEnrichment,
}: ToolCardProps) {
  const detailHref = tool.offlinePending ? "#" : `/tools/${encodeURIComponent(tool.id)}`;
  const source = URL.parse(tool.canonicalUrl);
  const isPrompt =
    Boolean(tool.prompt) || Boolean(source && xPostId(source.hostname, source.pathname));
  const promptCategoryLabel = tool.prompt
    ? PROMPT_CATEGORIES.find((item) => item.id === tool.prompt?.category)?.label ?? "通用"
    : null;

  const renderStatusChip = () => {
    if (tool.offlinePending) {
      return <Badge variant="brand">待同步</Badge>;
    }
    if (tool.enrichmentStatus === "pending" || tool.enrichmentStatus === "enriching") {
      return (
        <Badge variant="outline" className="bg-card/95 backdrop-blur-xs">
          {isPrompt ? "导入中" : "补全中"}
        </Badge>
      );
    }
    if (tool.enrichmentStatus === "failed") {
      return (
        <Badge variant="warning" className="bg-[var(--warning-soft)]/95">
          {isPrompt ? "导入失败" : "补全失败"}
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

  const compactTrafficLabel = trafficLabel(tool.traffic);
  let metricLabel =
    compactTrafficLabel === "暂无完整月份访问量" ? "暂无访问量" : compactTrafficLabel;
  // The hover title keeps the exact measured count behind the compact label.
  let metricTitle = trafficLabel(tool.traffic, undefined, { exact: true });
  if (sort === "pages" || sort === "bounce") {
    const value = trafficMetric(tool.traffic, sort);
    const label = sort === "pages" ? "每次访问页数" : "跳出率";
    if (value === null) {
      metricLabel = sort === "pages" ? "暂无页数数据" : "暂无跳出率数据";
      metricTitle = label + "暂无数据";
    } else {
      const formatted =
        sort === "pages" ? `${value.toFixed(2)} 页` : `${(value * 100).toFixed(1)}%`;
      const month = tool.traffic?.snapshotMonth ?? "";
      metricLabel = `${month} ${sort === "pages" ? "每次访问" : "跳出率"} ${formatted}`.trim();
      metricTitle = `${month} ${label} ${formatted}`.trim();
    }
  }

  if (isPrompt) {
    const previewText =
      tool.prompt?.text?.replace(/\s+/g, " ").trim() || tool.tagline?.trim() || "";
    metricLabel =
      previewText ||
      (tool.enrichmentStatus === "pending" || tool.enrichmentStatus === "enriching"
        ? "正在读取 X 原文…"
        : "点击编辑提示词");
    metricTitle = metricLabel;
  }

  const showDomain =
    !isPrompt && Boolean(tool.domain) && !isDomainRedundantWithName(tool.name, tool.domain);

  const showRetry =
    tool.enrichmentStatus === "failed" && Boolean(onRetryEnrichment) && isOnline;

  return (
    <article className="relative isolate linear-card linear-card-interactive group flex flex-col overflow-hidden rounded-[10px]">
      {/* Clickable Top Banner + Overlaid Title */}
      {tool.offlinePending ? (
        <div className="block">
          <ToolBanner
            name={tool.name}
            domain={tool.domain}
            screenshotUrl={tool.screenshotUrl}
            canonicalUrl={tool.canonicalUrl}
            statusBadge={renderStatusChip()}
            showTitleOverlay={false}
          />
        </div>
      ) : (
        <Link
          href={detailHref}
          onClick={onBeforeNavigate}
          aria-label={`查看 ${tool.name} 详情`}
          className="block after:absolute after:inset-0 after:z-[1] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--brand)]"
        >
          <ToolBanner
            name={tool.name}
            domain={tool.domain}
            screenshotUrl={tool.screenshotUrl}
            canonicalUrl={tool.canonicalUrl}
            statusBadge={renderStatusChip()}
            showTitleOverlay={false}
          />
        </Link>
      )}

      {/* Title plate: editorial name on paper, like the sign-in plate */}
      <div className="flex flex-1 flex-col gap-1.5 px-4 py-2.5 text-[12px]">
        <div className="flex min-w-0 items-baseline justify-between gap-3">
          <h2
            title={tool.name}
            className="min-w-0 truncate font-editorial text-[19px] font-medium leading-tight tracking-[-0.02em] text-foreground"
          >
            {tool.name}
          </h2>
          {isPrompt ? (
            <Badge variant="secondary" className="shrink-0">
              {promptCategoryLabel ? `${promptCategoryLabel}提示词` : "提示词"}
            </Badge>
          ) : showDomain ? (
            <span className="min-w-0 max-w-[45%] shrink truncate font-mono text-[11px] text-muted-foreground">
              {tool.domain}
            </span>
          ) : null}
        </div>
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            title={tool.offlinePending ? "联网后同步" : metricTitle}
            className="min-w-0 truncate text-[11.5px] tabular-nums text-muted-foreground"
          >
            {tool.offlinePending ? "联网后同步" : metricLabel}
          </span>

          {showRetry && onRetryEnrichment && (
            <StateButton variant="ghost" size="sm" busy={retrying}
              type="button"
              disabled={retrying}
              onClick={(e) => {
                e.stopPropagation();
                onRetryEnrichment(tool);
              }}
              className="touch-hit relative z-[2] inline-flex shrink-0 items-center h-auto gap-1 rounded-[5px] border border-border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:border-[var(--brand)] hover:text-foreground disabled:opacity-50 cursor-pointer"
              title="重试补全"
            >
              <RefreshCw className={cn("h-3 w-3", retrying && "animate-spin")} />
              <span>重试</span>
            </StateButton>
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
                  aria-label={`${tool.name} ${item.label}`}
                  onClick={(e) => e.stopPropagation()}
                  className="touch-hit relative z-[2] inline-flex items-center gap-0.5 text-muted-foreground transition-colors hover:text-[var(--brand-ink)]"
                >
                  <span>{item.label}</span>
                  <ExternalLink aria-hidden="true" className="h-2.5 w-2.5 opacity-60" />
                </a>
              </React.Fragment>
            ))}
          </div>
        )}
      </div>
      </div>
    </article>
  );
}

export function ToolGridLoading() {
  return (
    <div role="status" aria-label="正在加载工具库" className="grid grid-cols-1 gap-5 [overflow-anchor:none] sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: 6 }, (_, index) => (
        <div key={index} className="linear-card overflow-hidden rounded-[10px]">
          <Skeleton className="aspect-[15/8] w-full rounded-none border-b border-border" />
          <div className="space-y-1.5 px-4 py-2.5">
            <Skeleton className="h-6 w-32" />
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-[18px] w-28" />
              <Skeleton className="h-3.5 w-16" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
