import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const badgeVariants = cva(
  "inline-flex items-center gap-1 rounded-[4px] border px-1.5 py-0.5 text-[11px] font-medium leading-tight tracking-[-0.005em] transition-colors whitespace-nowrap",
  {
    variants: {
      variant: {
        default: "border-primary bg-primary text-primary-foreground",
        secondary: "border-border bg-secondary/90 text-secondary-foreground",
        outline: "border-border bg-card text-muted-foreground",
        brand:
          "border-[var(--brand-border)] bg-[var(--brand-soft)] text-[var(--brand-ink)]",
        positive:
          "border-[var(--positive-border)] bg-[var(--positive-soft)] text-[var(--positive)]",
        negative:
          "border-[var(--negative-border)] bg-[var(--negative-soft)] text-[var(--negative)]",
        warning:
          "border-[var(--warning-border)] bg-[var(--warning-soft)] text-[var(--warning)]",
        muted: "border-border/80 bg-muted text-muted-foreground",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  }
);

export interface BadgeProps
  extends React.HTMLAttributes<HTMLSpanElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}

export { Badge, badgeVariants };
