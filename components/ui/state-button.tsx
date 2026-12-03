"use client";

import { Loader2 } from "lucide-react";
import { Button, type ButtonProps } from "@/components/ui/button";
import { useControlWidth } from "@/components/ui/use-control-width";
import { cn } from "@/lib/utils";

export function StateButton({ busy = false, labelKey, children, disabled, className, ...props }:
  Omit<ButtonProps, "asChild"> & { busy?: boolean; labelKey?: string }) {
  const ref = useControlWidth<HTMLButtonElement>(labelKey);
  return (
    <Button {...props} ref={ref} aria-busy={busy || undefined} disabled={busy || disabled}
      className={cn("relative", className)}>
      <span className={cn("inline-flex items-center gap-[inherit] whitespace-nowrap", busy && "opacity-0")}>
        {children}
      </span>
      {busy && <span aria-hidden="true" className="absolute inset-0 grid place-items-center">
        <Loader2 className="motion-safe:animate-spin" />
      </span>}
    </Button>
  );
}
