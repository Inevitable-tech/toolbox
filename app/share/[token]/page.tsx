import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { CommunityReviewSection } from "@/components/community-review-section";
import { FieldSectionHeader } from "@/components/dither-primitives";
import { DitherRule } from "@/components/pixel-art";
import { ProductEventRow } from "@/components/product-event-row";
import { SharedToolMasthead } from "@/components/shared-tool-masthead";
import { ToolBanner } from "@/components/tool-banner";
import { ToolTrafficSection } from "@/components/tool-traffic-section";
import { normalizeProductEvent, normalizeToolDetail } from "@/lib/api/client";
import { db } from "@/lib/server/base";
import { attachTraffic } from "@/lib/server/library";
import { buildTrafficChartModel } from "@/lib/traffic";
import type { ProductEvent } from "@/lib/types";
import { cn, formatZhDate } from "@/lib/utils";
import { SaveShared } from "./save";

export const dynamic = "force-dynamic";

const UUID_RE = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

const ROADMAP_STATUS_LABELS: Record<string, { label: string; toneClass: string }> = {
  shipped: { label: "已上线", toneClass: "text-[var(--positive)]" },
  done: { label: "已上线", toneClass: "text-[var(--positive)]" },
  in_progress: { label: "进行中", toneClass: "text-[var(--brand-ink)]" },
  planned: { label: "计划中", toneClass: "text-muted-foreground" },
  exploring: { label: "探索中", toneClass: "text-muted-foreground" },
};

async function loadSharedProduct(token: string) {
  if (!UUID_RE.test(token)) return null;
  const [row] = await db()`
    SELECT p.id, p.name, p.url, p.domain, p.detail, p.feedback AS community, p.created_at AS "createdAt"
    FROM products p
    JOIN library l ON l.product_id = p.id
    WHERE l.share_token = ${token}
  `;
  if (!row) return null;
  const [withTraffic] = await attachTraffic([row]);
  const detail = normalizeToolDetail(withTraffic);
  const rawEvents = await db()`
    SELECT e.id, p.id AS "toolId", p.name AS "toolName", p.domain AS "toolDomain",
      e.title, e.presentation, e.url, e.sources, e.kind, e.at,
      (e.at < p.created_at) AS "isBackfill", e.basis
    FROM events e
    JOIN products p ON p.id = e.product_id
    WHERE e.product_id = ${row.id}
    ORDER BY e.at DESC, e.id DESC
    LIMIT 20
  `;
  const events: ProductEvent[] = rawEvents
    .map(normalizeProductEvent)
    .filter((ev): ev is ProductEvent => ev !== null);

  return { detail, events };
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ token: string }>;
}): Promise<Metadata> {
  const { token } = await params;
  if (!UUID_RE.test(token)) {
    return {
      title: "分享档案 · Toolbox",
      robots: { index: false, follow: false },
    };
  }
  try {
    const [row] = await db()`
      SELECT p.name, p.domain, p.detail->>'description' AS description
      FROM products p
      JOIN library l ON l.product_id = p.id
      WHERE l.share_token = ${token}
    `;
    if (!row) {
      return {
        title: "分享链接不可用 · Toolbox",
        robots: { index: false, follow: false },
      };
    }
    const name = typeof row.name === "string" && row.name ? row.name : String(row.domain ?? "工具档案");
    const desc =
      typeof row.description === "string" && row.description
        ? row.description.slice(0, 140)
        : `在 Toolbox 查看「${name}」的公开工具档案、社区评价与产品动态。`;
    return {
      title: `${name} · Toolbox 分享档案`,
      description: desc,
      robots: { index: false, follow: false },
    };
  } catch {
    return {
      title: "分享档案 · Toolbox",
      robots: { index: false, follow: false },
    };
  }
}

export default async function Shared({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const loaded = await loadSharedProduct(token);
  if (!loaded) notFound();

  const { detail, events } = loaded;

  const verifiedLinks: Array<{ label: string; href: string }> = [];
  if (detail.links.website) {
    verifiedLinks.push({ label: "官网", href: detail.links.website });
  }
  if (detail.links.github) {
    verifiedLinks.push({
      label: detail.links.repoOnly ? "仓库" : "GitHub",
      href: detail.links.github,
    });
  }
  if (detail.links.x) {
    verifiedLinks.push({ label: "X", href: detail.links.x });
  }

  const hasOverviewBody = Boolean(
    detail.tagline ||
      detail.description ||
      detail.useCases.length > 0 ||
      detail.features.length > 0
  );

  const hasArchiveFields = Boolean(
    detail.mechanism ||
      (detail.roadmap && detail.roadmap.length > 0) ||
      detail.maker ||
      detail.pricing ||
      detail.popularity?.githubStars
  );

  const community = detail.communityDetail;
  const hasCommunityPoints =
    community.positives.length > 0 ||
    community.negatives.length > 0 ||
    community.mixed.length > 0 ||
    (community.neutral?.length ?? 0) > 0;
  const showCommunitySection =
    hasCommunityPoints ||
    community.sampleCount > 0 ||
    community.status === "source_error";

  const trafficModel = buildTrafficChartModel(detail.traffic);
  const hasTrafficEngagement = Boolean(
    detail.traffic &&
      ((detail.traffic.duration != null && Number.isFinite(detail.traffic.duration)) ||
        (detail.traffic.pages != null && Number.isFinite(detail.traffic.pages)) ||
        (detail.traffic.bounce != null && Number.isFinite(detail.traffic.bounce)))
  );
  const showTrafficSection = trafficModel.status !== "empty" || hasTrafficEngagement;

  return (
    <div className="min-h-dvh flex flex-col bg-background">
      <SharedToolMasthead />

      <main className="flex-1 mx-auto w-full max-w-[840px] px-4 py-5 sm:px-6 sm:py-8 space-y-5">
        {/* Hero Specimen Dossier + Single Guest Save CTA */}
        <article className="field-plate overflow-hidden rounded-[12px]">
          <ToolBanner
            name={detail.name}
            domain={detail.domain}
            screenshotUrl={detail.screenshotUrl}
            size="detail"
            showTitleOverlay={false}
          />

          <header className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between px-4 py-4 sm:px-6 bg-[var(--surface-tint)]/70 border-b border-border/75">
            <div className="min-w-0 space-y-1">
              <h1 className="font-editorial text-[22px] sm:text-[26px] font-medium leading-tight tracking-[-0.02em] text-foreground break-words">
                {detail.name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted-foreground">
                <span className="font-mono text-foreground/75 truncate">
                  {detail.domain}
                </span>
                {detail.aliases.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{detail.aliases.join(" / ")}</span>
                  </>
                )}
              </div>
            </div>

            {verifiedLinks.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 shrink-0 sm:pt-0.5">
                {verifiedLinks.map((item) => (
                  <a
                    key={item.label}
                    href={item.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="touch-hit inline-flex items-center gap-1 rounded-[6px] border border-border bg-card px-2.5 py-1.5 text-[12px] font-medium text-foreground shadow-[0_1px_0_rgba(15,23,38,0.04)] transition-colors hover:border-[var(--brand)] hover:text-[var(--brand-ink)]"
                  >
                    <span>{item.label}</span>
                    <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-60" />
                  </a>
                ))}
              </div>
            )}
          </header>

          {hasOverviewBody && (
            <div className="px-4 py-4 sm:px-6 sm:py-5 space-y-5">
              {(detail.tagline || detail.description) && (
                <div className="space-y-1.5">
                  {detail.tagline && (
                    <p className="text-[14.5px] font-medium leading-snug text-foreground">
                      {detail.tagline}
                    </p>
                  )}
                  {detail.description && (
                    <p className="text-[13.5px] leading-[1.7] text-foreground/85 whitespace-pre-line">
                      {detail.description}
                    </p>
                  )}
                </div>
              )}

              {(detail.useCases.length > 0 || detail.features.length > 0) && (
                <div
                  className={cn(
                    "grid grid-cols-1 gap-5 pt-1",
                    detail.useCases.length > 0 && detail.features.length > 0
                      ? "md:grid-cols-2 md:gap-7"
                      : ""
                  )}
                >
                  {detail.useCases.length > 0 && (
                    <div className="space-y-2">
                      <h2 className="text-[12px] font-semibold tracking-[0.01em] text-muted-foreground">
                        使用场景
                      </h2>
                      <ul className="space-y-2">
                        {detail.useCases.map((uc, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-[13px] leading-[1.6] text-foreground/90"
                          >
                            <span
                              aria-hidden="true"
                              className="font-mono text-[11px] leading-[1.85] text-[var(--brand)] shrink-0 tabular-nums"
                            >
                              {String(idx + 1).padStart(2, "0")}
                            </span>
                            <span>{uc}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {detail.features.length > 0 && (
                    <div className="space-y-2">
                      <h2 className="text-[12px] font-semibold tracking-[0.01em] text-muted-foreground">
                        特点
                      </h2>
                      <ul className="space-y-2">
                        {detail.features.map((feat, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-2.5 text-[13px] leading-[1.6] text-foreground/90"
                          >
                            <span
                              aria-hidden="true"
                              className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-foreground/40"
                            />
                            <span>{feat}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Single Primary Guest Save CTA — no duplicate button elsewhere on page */}
          <SaveShared url={detail.canonicalUrl} toolName={detail.name} />
        </article>

        {/* Community Reviews */}
        {showCommunitySection && <CommunityReviewSection community={community} />}

        {/* Extended Archive (only when backed by verified data) */}
        {hasArchiveFields && (
          <section
            aria-labelledby="section-shared-archive"
            className="field-plate rounded-[11px] p-4 sm:p-6 space-y-4"
          >
            <FieldSectionHeader id="section-shared-archive" title="深度档案" />

            <dl className="divide-y divide-border/70">
              {detail.mechanism && (
                <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                  <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                    核心机制
                  </dt>
                  <dd className="text-[13px] leading-[1.65] text-foreground/90">
                    {detail.mechanism}
                  </dd>
                </div>
              )}

              {detail.roadmap && detail.roadmap.length > 0 && (
                <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1.5 sm:space-y-0">
                  <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                    路线图
                  </dt>
                  <dd>
                    <ul className="divide-y divide-border/60">
                      {detail.roadmap.map((item, idx) => {
                        const statusInfo =
                          ROADMAP_STATUS_LABELS[item.status.toLowerCase()] ?? {
                            label: item.status,
                            toneClass: "text-muted-foreground",
                          };
                        return (
                          <li
                            key={idx}
                            className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 first:pt-0 last:pb-0 text-[13px]"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <span className="font-medium text-foreground">
                                {item.title}
                              </span>
                              {item.detail && (
                                <p className="text-[12px] leading-relaxed text-muted-foreground">
                                  {item.detail}
                                </p>
                              )}
                            </div>
                            <span
                              className={cn(
                                "shrink-0 font-mono text-[11.5px] font-medium",
                                statusInfo.toneClass
                              )}
                            >
                              {statusInfo.label}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  </dd>
                </div>
              )}

              {detail.maker && (
                <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                  <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                    团队
                  </dt>
                  <dd className="space-y-0.5">
                    <div className="text-[13px] font-medium text-foreground">
                      {detail.maker.url ? (
                        <a
                          href={detail.maker.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="touch-hit inline-flex items-center gap-1 underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
                        >
                          <span>{detail.maker.name ?? "官方团队"}</span>
                          <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-60" />
                        </a>
                      ) : (
                        detail.maker.name ?? "—"
                      )}
                    </div>
                    {detail.maker.summary && (
                      <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                        {detail.maker.summary}
                      </p>
                    )}
                  </dd>
                </div>
              )}

              {detail.pricing && (
                <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                  <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                    定价
                  </dt>
                  <dd className="space-y-0.5">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-[13px] font-medium text-foreground">
                      <span>{detail.pricing.model ?? "公开定价"}</span>
                      {detail.pricing.url && (
                        <a
                          href={detail.pricing.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="touch-hit inline-flex items-center gap-0.5 text-[12px] font-normal text-muted-foreground underline decoration-border underline-offset-2 transition-colors hover:text-[var(--brand-ink)] hover:decoration-[var(--brand)]"
                        >
                          <span>定价页</span>
                          <ExternalLink aria-hidden="true" className="h-2.5 w-2.5 opacity-70" />
                        </a>
                      )}
                    </div>
                    {detail.pricing.summary && (
                      <p className="text-[12.5px] leading-relaxed text-muted-foreground">
                        {detail.pricing.summary}
                      </p>
                    )}
                  </dd>
                </div>
              )}

              {detail.popularity?.githubStars && (
                <div className="py-3 first:pt-0 last:pb-0 sm:grid sm:grid-cols-[96px_1fr] sm:gap-4 space-y-1 sm:space-y-0">
                  <dt className="font-mono text-[11.5px] leading-[1.7] text-muted-foreground">
                    GitHub Stars
                  </dt>
                  <dd className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                    <span className="font-mono text-[15px] font-semibold tabular-nums text-foreground">
                      {detail.popularity.githubStars.count.toLocaleString("zh-CN")}
                    </span>
                    {detail.popularity.githubStars.sampledAt && (
                      <span className="font-mono text-[11.5px] text-muted-foreground">
                        · {formatZhDate(detail.popularity.githubStars.sampledAt)}
                      </span>
                    )}
                  </dd>
                </div>
              )}
            </dl>
          </section>
        )}

        {/* Monthly Website Traffic */}
        {showTrafficSection && <ToolTrafficSection traffic={detail.traffic} />}

        {/* Recent Product Updates */}
        {events.length > 0 && (
          <section
            aria-labelledby="section-shared-timeline"
            className="field-plate rounded-[11px] p-4 sm:p-6 space-y-3"
          >
            <FieldSectionHeader
              id="section-shared-timeline"
              title="最近动态"
              count={events.length}
            />
            <div className="divide-y divide-border/75 -mx-2">
              {events.map((ev) => (
                <ProductEventRow
                  key={ev.id}
                  event={ev}
                  variant="detail"
                  trackOpen={false}
                />
              ))}
            </div>
          </section>
        )}

        {/* Quiet Provenance Footer */}
        <footer className="space-y-2.5 pt-2 pb-4">
          <DitherRule />
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            本页为 Toolbox 公开只读分享档案，仅包含公开收集的产品资料，不包含分享者的个人笔记。
          </p>
        </footer>
      </main>
    </div>
  );
}
