"use client";

import * as React from "react";
import { cn } from "@/lib/utils";

export function AnimatedHeight({ children, className }: { children: React.ReactNode; className?: string }) {
  const outer = React.useRef<HTMLDivElement>(null);
  const inner = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const box = outer.current;
    const content = inner.current;
    if (!box || !content) return;
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const style = getComputedStyle(box);
    const durationToken = style.getPropertyValue("--dur-base").trim();
    const duration = parseFloat(durationToken) * (durationToken.endsWith("ms") ? 1 : 1000);
    const easing = style.getPropertyValue("--ease-out").trim();
    let height = content.offsetHeight;
    let width = content.offsetWidth;
    let motion: Animation | undefined;
    const observer = new ResizeObserver(() => {
      const nextHeight = content.offsetHeight;
      const nextWidth = content.offsetWidth;
      if (nextWidth !== width || preference.matches) {
        motion?.cancel();
      } else if (nextHeight !== height) {
        const from = motion?.playState === "running" ? box.offsetHeight : height;
        motion?.cancel();
        motion = box.animate(
          [{ height: `${from}px`, overflow: "hidden" }, { height: `${nextHeight}px`, overflow: "hidden" }],
          { duration, easing }
        );
      }
      height = nextHeight;
      width = nextWidth;
    });
    observer.observe(content);
    return () => {
      observer.disconnect();
      motion?.cancel();
    };
  }, []);

  return <div ref={outer} className="min-h-0"><div ref={inner} className={cn("flow-root", className)}>{children}</div></div>;
}
