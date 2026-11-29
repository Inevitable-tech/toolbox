import * as React from "react";
import { cn } from "@/lib/utils";

const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => {
  return (
    <textarea
      className={cn(
        "flex min-h-[84px] w-full rounded-[7px] border border-input bg-card px-3 py-2 text-[13.5px] leading-relaxed text-foreground placeholder:text-muted-foreground/80 transition-colors focus-visible:outline-none focus-visible:border-foreground focus-visible:ring-2 focus-visible:ring-ring/12 disabled:cursor-not-allowed disabled:opacity-50",
        className
      )}
      ref={ref}
      {...props}
    />
  );
});
Textarea.displayName = "Textarea";

export { Textarea };
