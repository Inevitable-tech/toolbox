import Link from "next/link";
import { ArrowLeft, ArrowUpRight } from "lucide-react";
import { BayerDitherStrip } from "@/components/dither-primitives";
import { NAV_LINKS } from "@/lib/nav-links";

export function NavLinksView() {
  return (
    <div className="mx-auto max-w-[840px] space-y-5 pb-12">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 rounded-[7px] px-2 py-1 -ml-2 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>工具库</span>
        </Link>
      </div>

      <div className="space-y-3">
        <h1 className="font-editorial text-[24px] sm:text-[26px] font-medium leading-tight tracking-[-0.02em] text-foreground">
          导航
        </h1>
        <BayerDitherStrip cols={72} rows={3} direction="ltr" className="h-[5px]" />
      </div>

      <ul className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {NAV_LINKS.map((link) => (
          <li key={link.url}>
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="group flex h-full items-start justify-between gap-3 rounded-[10px] border border-border bg-card px-4 py-3.5 shadow-[0_1px_0_rgba(15,23,38,0.06)] transition-colors hover:border-[var(--brand)]"
            >
              <span className="min-w-0 space-y-1">
                <span className="block truncate text-[14px] font-medium text-foreground">
                  {link.name}
                </span>
                <span className="block truncate font-mono text-[11.5px] text-muted-foreground">
                  {link.host}
                </span>
              </span>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-muted-foreground transition-colors group-hover:text-[var(--brand)]" />
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}
