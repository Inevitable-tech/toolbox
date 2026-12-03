"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PixelToolboxMark } from "@/components/pixel-art";
import { useToolbox } from "@/components/providers/toolbox-provider";

import { useControlWidth } from "@/components/ui/use-control-width";
import { cn } from "@/lib/utils";

export function SharedToolMasthead({
  label = "公开分享档案",
  maxWidthClassName = "max-w-[840px]",
}: {
  label?: string;
  maxWidthClassName?: string;
}) {
  const { user, authLoading } = useToolbox();

  const action = !authLoading && user ? "我的工具库" : "打开 Toolbox";
  const actionRef = useControlWidth<HTMLAnchorElement>(action);

  return (
    <header className="sticky top-0 z-30 border-b border-[var(--border-strong)]/80 bg-background/92 backdrop-blur-md">
      <div
        className={cn(
          "mx-auto flex h-[54px] items-center justify-between gap-3 px-4 sm:px-6",
          maxWidthClassName
        )}
      >
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <Link
            href="/"
            className="group flex shrink-0 items-center gap-1.5 sm:gap-2 text-foreground"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-[6px] border border-foreground/20 bg-card shadow-[0_1px_0_rgba(15,23,38,0.08)] transition-colors group-hover:border-[var(--brand)]">
              <PixelToolboxMark className="h-5 w-5" />
            </span>
            <span className="font-editorial text-[16.5px] sm:text-[18.5px] font-medium leading-none tracking-[-0.02em]">
              Toolbox
            </span>
          </Link>

          <span
            aria-hidden="true"
            className="h-3.5 w-px bg-[var(--border-strong)]/70"
          />

          <span className="truncate font-mono text-[11px] text-muted-foreground">
            {label}
          </span>
        </div>

        <Link
          href="/"
          ref={actionRef}
          className="touch-hit relative inline-flex shrink-0 items-center gap-1 rounded-[7px] px-2 py-1 text-[12.5px] font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
        >
          <span className="inline-flex items-center gap-1 whitespace-nowrap">{action}<ArrowRight aria-hidden="true" className="h-3.5 w-3.5 opacity-75" /></span>
        </Link>
      </div>
    </header>
  );
}
