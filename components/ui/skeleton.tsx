import * as React from "react";
import { cn } from "@/lib/utils";

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-[8px] border border-border/60 bg-secondary/85 dither-matrix-subtle",
        className
      )}
      {...props}
    />
  );
}

export { Skeleton };
