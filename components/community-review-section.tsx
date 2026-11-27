"use client";

import * as React from "react";
import { AlertCircle, ChevronRight, ExternalLink } from "lucide-react";
import { DitherSentimentBar, FieldSectionHeader } from "@/components/dither-primitives";
import { Badge } from "@/components/ui/badge";
import type { CommunityPoint, CommunitySummary } from "@/lib/types";
import { reviewText } from "@/lib/review-text";
import { cn, formatPercent, formatZhDate } from "@/lib/utils";

interface CommunityReviewSectionProps {
  community: CommunitySummary;
}

export function CommunityReviewSection({ community }: CommunityReviewSectionProps) {
  const [expandedKeys, setExpandedKeys] = React.useState<Record<string, boolean>>({});

  const togglePoint = (key: string) => {
    setExpandedKeys((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const neutralPoints = community.neutral ?? [];
  const hasPoints =
    community.positives.length > 0 ||
    community.negatives.length > 0 ||
    community.mixed.length > 0 ||
    neutralPoints.length > 0;

  const sourceComposition =
    community.platformCounts && community.platformCounts.length > 0
      ? community.platformCounts.map((p) => `${p.platform} ${p.count}`).join(" · ")
      : community.platforms.join(" · ");

  return (
    <section
      aria-labelledby="section-community"
      className="field-plate rounded-[11px] p-5 sm:p-6 space-y-4"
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
              <Badge variant="negative">来源异常</Badge>
            )}
          </>
        }
        meta={
          <>
            <span className="font-mono">近 {community.windowDays} 天</span>
            {community.lastCheckedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{formatZhDate(community.lastCheckedAt)}</span>
              </>
            )}
          </>
        }
      />

      {/* Compact Empty / Error States */}
      {community.status === "not_started" && !hasPoints ? (
        <p className="text-[12.5px] text-muted-foreground">尚未采集公开反馈。</p>
      ) : community.status === "no_results" && !hasPoints ? (
        <p className="text-[12.5px] text-muted-foreground">
          近 {community.windowDays} 天暂无可核对的公开反馈。
        </p>
      ) : community.status === "source_error" && !hasPoints ? (
        <div className="flex items-start gap-2 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--negative)]">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <div>社区来源暂时访问失败。</div>
            {community.errorMessage && (
              <div className="mt-0.5 text-[11.5px] opacity-85">{community.errorMessage}</div>
            )}
          </div>
        </div>
      ) : (
        <>
          {/* Sample-First Readout: Leads with Author Count + Source Composition + Explicit Sample-Only Split */}
          {community.sampleCount > 0 && (
            <div className="rounded-[9px] border border-border bg-[var(--surface-tint)] px-4 py-3.5 space-y-3">
              <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-baseline gap-2">
                    <span className="font-editorial text-[28px] font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground">
                      {community.sampleCount}
                    </span>
                    <span className="text-[13px] font-medium text-foreground">
                      位样本作者
                    </span>
                  </div>
                  {sourceComposition && (
                    <div className="font-mono text-[11px] text-muted-foreground">
                      {sourceComposition}
                    </div>
                  )}
                </div>

                <div
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] font-mono tabular-nums"
                  aria-label="样本倾向分布（仅统计收录样本）"
                >
                  {(community.positiveCount > 0 || community.positiveRate !== null) && (
                    <span
                      className={cn(
                        community.positiveCount > 0
                          ? "text-[var(--positive)] font-medium"
                          : "text-muted-foreground"
                      )}
                    >
                      纯好评 {formatPercent(community.positiveRate)} ({community.positiveCount})
                    </span>
                  )}
                  {community.mixedCount > 0 && (
                    <span className="text-[var(--warning)] font-medium">
                      并存 {formatPercent(community.mixedRate)} ({community.mixedCount})
                    </span>
                  )}
                  {community.neutralCount > 0 && (
                    <span className="text-muted-foreground font-medium">
                      中性 {formatPercent(community.neutralRate)} ({community.neutralCount})
                    </span>
                  )}
                  {community.negativeCount > 0 && (
                    <span className="text-[var(--negative)] font-medium">
                      负面 {formatPercent(community.negativeRate)} ({community.negativeCount})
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

          {/* Pros / Cons / Mixed / Neutral Usage Lists with Expandable Source Evidence */}
          {hasPoints && (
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

              {neutralPoints.length > 0 && (
                <PointGroup
                  title="使用记录"
                  tone="neutral"
                  points={neutralPoints}
                  prefix="neu"
                  expandedKeys={expandedKeys}
                  onToggle={togglePoint}
                />
              )}
            </div>
          )}

          {(hasPoints || community.sampleCount > 0) && (
            <p className="text-[11.5px] text-muted-foreground">
              比例仅反映收录样本，不代表整体口碑；点「依据」核对原帖。
            </p>
          )}
        </>
      )}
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
  tone: "positive" | "negative" | "mixed" | "neutral";
  points: CommunityPoint[];
  prefix: string;
  expandedKeys: Record<string, boolean>;
  onToggle: (key: string) => void;
}) {
  const badgeVariant =
    tone === "positive"
      ? "positive"
      : tone === "negative"
        ? "negative"
        : tone === "mixed"
          ? "warning"
          : "secondary";

  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <Badge variant={badgeVariant}>{title}</Badge>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {points.length}
        </span>
      </div>

      <ul className="divide-y divide-border/80 rounded-[8px] border border-border bg-card overflow-hidden">
        {points.map((point, idx) => {
          const key = `${prefix}-${point.id ?? idx}`;
          const expanded = Boolean(expandedKeys[key]);
          const hasEvidence = point.evidence.length > 0;

          return (
            <li key={key}>
              <div className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                <p className="whitespace-pre-wrap text-[13px] leading-[1.65] text-foreground">
                  {reviewText(point.summary)}
                </p>

                {hasEvidence && (
                  <button
                    type="button"
                    onClick={() => onToggle(key)}
                    aria-expanded={expanded}
                    aria-controls={`${prefix}-evidence-${idx}`}
                    className="touch-hit mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-[5px] border border-transparent px-1.5 py-0.5 text-[11.5px] font-medium text-muted-foreground transition-colors hover:border-border hover:bg-secondary/70 hover:text-foreground cursor-pointer"
                  >
                    <span>{expanded ? "收起" : `依据 (${point.evidence.length})`}</span>
                    {/* One chevron that rotates, so the control reads as the same object changing state */}
                    <ChevronRight aria-hidden="true" className="disclosure-chevron h-3 w-3" />
                  </button>
                )}
              </div>

              {hasEvidence && (
                <div
                  id={`${prefix}-evidence-${idx}`}
                  data-open={expanded ? "true" : "false"}
                  inert={!expanded}
                  className="disclosure-panel"
                >
                <div className="disclosure-inner">
                <div className="border-t border-border/80 bg-[var(--surface-tint)] px-3.5 py-3 space-y-2.5">
                  {point.evidence.map((ev, evIdx) => {
                    const summaryPlain = reviewText(point.summary).trim();
                    const quotePlain = ev.quote ? reviewText(ev.quote).trim() : "";
                    const showQuote = Boolean(quotePlain) && quotePlain !== summaryPlain;
                    return (
                    <div
                      key={ev.id ?? evIdx}
                      className={cn(
                        "text-[12.5px] space-y-1.5",
                        evIdx > 0 && "border-t border-border/75 pt-2.5"
                      )}
                    >
                      {showQuote && (
                        <blockquote className="whitespace-pre-wrap border-l-2 border-[var(--brand)]/65 pl-3 text-foreground/80 leading-relaxed">
                          “{quotePlain}”
                        </blockquote>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
                        <div className="flex flex-wrap items-center gap-1.5 font-mono">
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
                            className="touch-hit inline-flex items-center gap-1 font-medium text-foreground transition-colors hover:text-[var(--brand-ink)]"
                          >
                            <span>原帖</span>
                            <ExternalLink aria-hidden="true" className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    </div>
                    );
                  })}
                </div>
                </div>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
