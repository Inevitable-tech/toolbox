"use client";

import * as React from "react";
import { ExternalLink } from "lucide-react";
import { BayerDitherStrip } from "@/components/dither-primitives";
import { ToolBanner } from "@/components/tool-banner";
import { cn } from "@/lib/utils";

/**
 * Dossier identity plate shared by the tool detail and public share pages.
 * Mirrors the sign-in plate: artwork (real website cover, or the seeded
 * dither plate when none exists) beside an editorial title, a Bayer strip and
 * the page's primary action at the foot of the title column.
 */
export function ToolIdentityPlate({
  name,
  domain,
  aliases,
  screenshotUrl,
  canonicalUrl,
  statusBadge,
  links,
  linkActions,
  primaryAction,
}: {
  name: string;
  domain: string;
  aliases?: string[];
  screenshotUrl?: string | null;
  canonicalUrl?: string;
  statusBadge?: React.ReactNode;
  /** `onClick` may take over a plain tap (e.g. the mobile site preview); the href stays the native fallback. */
  links: Array<{
    label: string;
    href: string;
    onClick?: React.MouseEventHandler<HTMLAnchorElement>;
    ref?: React.Ref<HTMLAnchorElement>;
  }>;
  /** Extra compact controls placed beside the official links (e.g. retry). */
  linkActions?: React.ReactNode;
  /** Primary page action placed where the sign-in button sits on the landing plate. */
  primaryAction?: React.ReactNode;
}) {
  const hasLinkRow = links.length > 0 || Boolean(linkActions);

  return (
    <div className="md:grid md:grid-cols-12">
      <div className="md:col-span-7 md:border-r md:border-border md:bg-[var(--surface-well)]">
        <ToolBanner
          name={name}
          domain={domain}
          screenshotUrl={screenshotUrl}
          canonicalUrl={canonicalUrl}
          size="detail"
          showTitleOverlay={false}
          statusBadge={statusBadge}
        />
      </div>

      <header className="flex min-w-0 flex-col justify-between gap-6 p-5 sm:p-6 md:col-span-5 md:p-7">
        <div className="space-y-3.5">
          <div className="space-y-1.5">
            <h1 className="font-editorial text-[30px] sm:text-[36px] font-medium leading-[1.06] tracking-[-0.025em] text-foreground break-words">
              {name}
            </h1>
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12px] text-muted-foreground">
              <span className="font-mono text-foreground/75 break-all">{domain}</span>
              {aliases && aliases.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{aliases.join(" / ")}</span>
                </>
              )}
            </p>
          </div>
          <BayerDitherStrip cols={44} rows={3} direction="ltr" className="h-[5px]" />
        </div>

        {(hasLinkRow || primaryAction) && (
          <div className="space-y-3">
            {hasLinkRow && (
              <div className="flex flex-wrap items-center gap-2">
                {links.map((item) => (
                  <a
                    key={item.label}
                    ref={item.ref}
                    href={item.href}
                    onClick={item.onClick}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(
                      "touch-hit inline-flex items-center gap-1 rounded-[6px] border border-border bg-card px-2.5 py-1.5 text-[12px] font-medium text-foreground",
                      "shadow-[0_1px_0_rgba(15,23,38,0.04)] transition-colors hover:border-[var(--brand)] hover:text-[var(--brand-ink)]"
                    )}
                  >
                    <span>{item.label}</span>
                    <ExternalLink aria-hidden="true" className="h-3 w-3 opacity-60" />
                  </a>
                ))}
                {linkActions}
              </div>
            )}
            {primaryAction}
          </div>
        )}
      </header>
    </div>
  );
}
