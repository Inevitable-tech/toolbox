"use client";

import * as React from "react";
import { StateButton } from "@/components/ui/state-button";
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
      className="field-plate rounded-[11px] p-4 sm:p-6 space-y-4"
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
        <p className="text-[12.5px] text-muted-foreground">暂无可核对的公开反馈。</p>
      ) : community.status === "source_error" && !hasPoints ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-[8px] border border-[var(--negative-border)] bg-[var(--negative-soft)] px-3.5 py-2.5 text-[12.5px] text-[var(--negative)]"
        >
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
          {/* Sample-First Readout: Direct on Plate (no inner box), explicit author counts vs quote counts */}
          {community.sampleCount > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-end sm:justify-between">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-editorial text-[26px] font-medium leading-none tracking-[-0.03em] tabular-nums text-foreground">
                      {community.sampleCount}
                    </span>
                    <span className="text-[13px] font-medium text-foreground">
                      位样本作者
                    </span>
                    {sourceComposition && (
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {sourceComposition}
                      </span>
                    )}
                  </div>
                </div>

                <div
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] font-mono tabular-nums"
                  aria-label="样本作者倾向分布（仅统计收录样本作者）"
                >
                  {(community.positiveCount > 0 || community.positiveRate !== null) && (
                    <span
                      className={cn(
                        community.positiveCount > 0
                          ? "text-[var(--positive)] font-medium"
                          : "text-muted-foreground"
                      )}
                    >
                      纯好评 {formatPercent(community.positiveRate)} ({community.positiveCount}人)
                    </span>
                  )}
                  {community.mixedCount > 0 && (
                    <span className="text-[var(--warning)] font-medium">
                      并存 {formatPercent(community.mixedRate)} ({community.mixedCount}人)
                    </span>
                  )}
                  {community.neutralCount > 0 && (
                    <span className="text-muted-foreground font-medium">
                      中性 {formatPercent(community.neutralRate)} ({community.neutralCount}人)
                    </span>
                  )}
                  {community.negativeCount > 0 && (
                    <span className="text-[var(--negative)] font-medium">
                      负面 {formatPercent(community.negativeRate)} ({community.negativeCount}人)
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

          {/* Pros / Cons / Mixed / Neutral Usage Lists without nested box framing */}
          {hasPoints && (
            <div className="space-y-4 pt-1">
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
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              比例按样本作者统计，不代表整体口碑；条数为引述数。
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
  const toneClasses =
    tone === "positive"
      ? { dot: "bg-[var(--positive)]", label: "text-[var(--positive)]" }
      : tone === "negative"
        ? { dot: "bg-[var(--negative)]", label: "text-[var(--negative)]" }
        : tone === "mixed"
          ? { dot: "bg-[var(--warning)]", label: "text-[var(--warning)]" }
          : { dot: "bg-muted-foreground/65", label: "text-muted-foreground" };

  const totalQuotes = points.reduce((sum, pt) => sum + pt.evidence.length, 0);
  const countLabel =
    totalQuotes === 0
      ? `${points.length} 条观点`
      : totalQuotes === points.length
        ? `${points.length} 条引述`
        : `${points.length} 条观点 · ${totalQuotes} 条引述`;

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <span
          aria-hidden="true"
          className={cn("h-1.5 w-1.5 shrink-0 rounded-[1px]", toneClasses.dot)}
        />
        <h3 className={cn("text-[12.5px] font-semibold tracking-[-0.01em]", toneClasses.label)}>
          {title}
        </h3>
        <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
          {countLabel}
        </span>
      </div>

      <ul className="divide-y divide-border/70">
        {points.map((point, idx) => {
          const key = `${prefix}-${point.id ?? idx}`;
          const expanded = Boolean(expandedKeys[key]);
          const hasEvidence = point.evidence.length > 0;

          return (
            <li key={key}>
              <div className="flex flex-col gap-1.5 py-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
                <p className="min-w-0 flex-1 whitespace-pre-wrap text-[13.5px] leading-[1.65] text-foreground">
                  {reviewText(point.summary)}
                </p>

                {hasEvidence && (
                  <StateButton variant="ghost" size="sm" labelKey={expanded ? "close" : `open-${point.evidence.length}`}
                    type="button"
                    onClick={() => onToggle(key)}
                    aria-expanded={expanded}
                    aria-controls={`${prefix}-evidence-${idx}`}
                    className="touch-hit inline-flex h-auto w-fit px-0 shrink-0 items-center gap-1 rounded-[5px] py-0.5 sm:mt-0.5 sm:px-1.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-secondary/60 hover:text-[var(--brand-ink)] cursor-pointer"
                  >
                    <span>{expanded ? "收起依据" : `依据 (${point.evidence.length})`}</span>
                    {/* One chevron that rotates, so the control reads as the same object changing state */}
                    <ChevronRight aria-hidden="true" className="disclosure-chevron h-3 w-3" />
                  </StateButton>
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
                    <div className="mb-2.5 ml-0.5 border-l-2 border-[var(--brand)]/60 pl-3 py-0.5 space-y-2.5">
                      {point.evidence.map((ev, evIdx) => {
                        const summaryPlain = reviewText(point.summary).trim();
                        const quotePlain = ev.quote ? reviewText(ev.quote).trim() : "";
                        const showQuote = Boolean(quotePlain) && quotePlain !== summaryPlain;
                        return (
                          <div key={ev.id ?? evIdx} className="space-y-1 text-[12.5px]">
                            {showQuote && (
                              <blockquote className="whitespace-pre-wrap text-foreground/80 leading-[1.6]">
                                “{quotePlain}”
                              </blockquote>
                            )}
                            <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
                              <span className="font-mono font-medium text-foreground/80">
                                {ev.platform}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono">{ev.author}</span>
                              {ev.date && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="font-mono">{formatZhDate(ev.date)}</span>
                                </>
                              )}
                              {ev.url && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <a
                                    href={ev.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="touch-hit inline-flex items-center gap-0.5 font-medium text-foreground/85 underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
                                  >
                                    <span>原帖</span>
                                    <ExternalLink aria-hidden="true" className="h-2.5 w-2.5 opacity-70" />
                                  </a>
                                </>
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
