"use client";

import * as React from "react";
import { AlertCircle, ChevronDown, ChevronRight, ExternalLink } from "lucide-react";
import { DitherSentimentBar, FieldSectionHeader } from "@/components/dither-primitives";
import { Badge } from "@/components/ui/badge";
import type { CommunityPoint, CommunitySummary } from "@/lib/types";
import { cn, formatPercent, formatZhDate } from "@/lib/utils";

interface CommunityReviewSectionProps {
  community: CommunitySummary;
}

export function CommunityReviewSection({ community }: CommunityReviewSectionProps) {
  const [expandedKeys, setExpandedKeys] = React.useState<Record<string, boolean>>({});

  const togglePoint = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const hasPoints =
    community.positives.length > 0 ||
    community.negatives.length > 0 ||
    community.mixed.length > 0;

  return (
    <section
      aria-labelledby="section-community"
      className="field-plate rounded-[11px] p-5 sm:p-6 space-y-5"
    >
      <FieldSectionHeader
        id="section-community"
        title="社区评价"
        badge={
          <>
            {community.status === "insufficient" && (
              <Badge variant="warning">样本不足</Badge>
            )}
            {community.status === "source_error" && (
              <Badge variant="negative">来源访问异常</Badge>
            )}
          </>
        }
        meta={
          <>
            <span className="font-mono">近 {community.windowDays} 天</span>
            {community.platforms.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>{community.platforms.join(" / ")}</span>
              </>
            )}
            {community.lastCheckedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>更新于 {formatZhDate(community.lastCheckedAt)}</span>
              </>
            )}
          </>
        }
      />

      {/* Empty / Error / Pending States per PRD 65 */}
      {community.status === "not_started" && !hasPoints ? (
        <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-tint)] px-4 py-5 text-[13px] text-muted-foreground">
          社区检索尚未开始，系统将在后台收集 Hacker News、Reddit 与 X 的公开第一手体验。
        </div>
      ) : community.status === "no_results" && !hasPoints ? (
        <div className="rounded-[8px] border border-dashed border-[var(--border-strong)] bg-[var(--surface-tint)] px-4 py-5 text-[13px] text-muted-foreground">
          近 {community.windowDays} 天未检索到可核对的公开第一手用户反馈。
        </div>
      ) : community.status === "source_error" && !hasPoints ? (
        <div className="flex items-start gap-2 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-4 py-3.5 text-[13px] text-[var(--negative)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div>社区来源暂时访问失败，稍后将自动重试。</div>
            {community.errorMessage && (
              <div className="mt-0.5 text-[12px] opacity-85">{community.errorMessage}</div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Editorial Verdict Readout + Dithered Sentiment Distribution Bar */}
          {community.sampleCount > 0 && (
            <div className="rounded-[9px] border border-border bg-[var(--surface-tint)] p-4 space-y-3.5">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div className="flex items-baseline gap-3">
                  {community.positiveRate !== null && (
                    <div className="font-editorial text-[34px] font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground">
                      {formatPercent(community.positiveRate)}
                    </div>
                  )}
                  <div className="text-[12.5px] text-muted-foreground">
                    {community.positiveRate !== null && (
                      <span className="mr-1.5 font-medium text-foreground">好评率</span>
                    )}
                    <span>
                      共{" "}
                      <span className="font-mono font-medium tabular-nums text-foreground">
                        {community.sampleCount}
                      </span>{" "}
                      位作者样本
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[12px] font-mono tabular-nums">
                  {community.positiveCount > 0 && (
                    <span className="text-[var(--positive)] font-medium">
                      好评 {formatPercent(community.positiveRate)}（{community.positiveCount}）
                    </span>
                  )}
                  {community.negativeCount > 0 && (
                    <span className="text-[var(--negative)] font-medium">
                      负面 {formatPercent(community.negativeRate)}（{community.negativeCount}）
                    </span>
                  )}
                  {community.mixedCount > 0 && (
                    <span className="text-[var(--warning)]">
                      并存 {formatPercent(community.mixedRate)}（{community.mixedCount}）
                    </span>
                  )}
                  {community.neutralCount > 0 && (
                    <span className="text-muted-foreground">
                      中性 {formatPercent(community.neutralRate)}（{community.neutralCount}）
                    </span>
                  )}
                </div>
              </div>

              <DitherSentimentBar
                positiveCount={community.positiveCount}
                mixedCount={community.mixedCount}
                neutralCount={community.neutralCount}
                negativeCount={community.negativeCount}
                sampleCount={community.sampleCount}
              />
            </div>
          )}

          {/* Pros / Cons / Mixed Bullet Lists with Expandable Source Evidence */}
          <div className="space-y-4">
            {community.positives.length > 0 && (
              <PointGroup
                title="好评"
                tone="positive"
                points={community.positives}
                prefix="pos"
                expandedKeys={expandedKeys}
                onToggle={togglePoint}
              />
            )}

            {community.negatives.length > 0 && (
              <PointGroup
                title="负面"
                tone="negative"
                points={community.negatives}
                prefix="neg"
                expandedKeys={expandedKeys}
                onToggle={togglePoint}
              />
            )}

            {community.mixed.length > 0 && (
              <PointGroup
                title="褒贬并存"
                tone="mixed"
                points={community.mixed}
                prefix="mix"
                expandedKeys={expandedKeys}
                onToggle={togglePoint}
              />
            )}
          </div>
        </>
      )}

      <p className="text-[11.5px] text-muted-foreground">
        检索样本仅代表收录到的公开反馈；点击任意观点可展开原始出处核对。
      </p>
    </section>
  );
}

function PointGroup({
  title,
  tone,
  points,
  prefix,
  expandedKeys,
  onToggle,
}: {
  title: string;
  tone: "positive" | "negative" | "mixed";
  points: CommunityPoint[];
  prefix: string;
  expandedKeys: Record<string, boolean>;
  onToggle: (key: string) => void;
}) {
  const badgeVariant =
    tone === "positive" ? "positive" : tone === "negative" ? "negative" : "warning";

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Badge variant={badgeVariant}>{title}</Badge>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {points.length} 条观点
        </span>
      </div>

      <ul className="space-y-2">
        {points.map((point, idx) => {
          const key = `${prefix}-${point.id ?? idx}`;
          const expanded = Boolean(expandedKeys[key]);
          const hasEvidence = point.evidence.length > 0;

          return (
            <li
              key={key}
              className="rounded-[8px] border border-border bg-card transition-colors hover:border-[var(--border-strong)]"
            >
              <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                <p className="text-[13.5px] leading-relaxed text-foreground">
                  {point.summary}
                </p>

                {hasEvidence && (
                  <button
                    type="button"
                    onClick={() => onToggle(key)}
                    aria-expanded={expanded}
                    className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-transparent px-1.5 py-0.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:border-border hover:bg-secondary/70 hover:text-foreground cursor-pointer"
                  >
                    <span>{expanded ? "收起依据" : `依据 (${point.evidence.length})`}</span>
                    {expanded ? (
                      <ChevronDown className="h-3 w-3" />
                    ) : (
                      <ChevronRight className="h-3 w-3" />
                    )}
                  </button>
                )}
              </div>

              {expanded && hasEvidence && (
                <div className="border-t border-border bg-[var(--surface-tint)] px-3.5 py-3 space-y-2.5 rounded-b-[8px]">
                  {point.evidence.map((ev, evIdx) => (
                    <div
                      key={ev.id ?? evIdx}
                      className={cn(
                        "text-[12.5px] space-y-1.5",
                        evIdx > 0 && "border-t border-border/75 pt-2.5"
                      )}
                    >
                      {ev.quote && (
                        <blockquote className="border-l-2 border-[var(--brand)]/65 pl-3 text-foreground/80 leading-relaxed">
                          “{ev.quote}”
                        </blockquote>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                        <div className="flex items-center gap-1.5 font-mono">
                          <span className="rounded-[4px] border border-border bg-card px-1.5 py-0.5 text-[10.5px] text-foreground/85">
                            {ev.platform}
                          </span>
                          <span>{ev.author}</span>
                          {ev.date && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{formatZhDate(ev.date)}</span>
                            </>
                          )}
                        </div>
                        {ev.url && (
                          <a
                            href={ev.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-foreground transition-colors hover:text-[var(--brand-ink)]"
                          >
                            <span>查看原帖</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
