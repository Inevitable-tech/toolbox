import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-[7px] text-[13px] font-medium tracking-[-0.01em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/35 focus-visible:ring-offset-1 disabled:pointer-events-none disabled:opacity-45 [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0 cursor-pointer select-none",
  {
    variants: {
      variant: {
        default:
          "press-scale bg-primary text-primary-foreground border border-primary shadow-[0_1px_0_rgba(15,23,38,0.22)] hover:bg-[#1c2940]",
        brand:
          "press-scale bg-[var(--brand)] text-white border border-[var(--brand)] shadow-[0_1px_0_rgba(23,61,166,0.35)] hover:bg-[var(--brand-hover)]",
        secondary:
          "press-scale bg-secondary text-secondary-foreground border border-border hover:bg-[#d7e0ed] hover:border-[var(--border-strong)]",
        outline:
          "press-scale border border-border bg-card text-foreground shadow-[0_1px_0_rgba(15,23,38,0.04)] hover:bg-[var(--surface-tint)] hover:border-foreground/55",
        ghost: "press-scale text-muted-foreground hover:bg-secondary/90 hover:text-foreground",
        destructive:
          "press-scale bg-destructive text-destructive-foreground border border-destructive hover:bg-[#961c2b]",
        link: "transition-colors duration-150 text-foreground underline-offset-4 hover:underline",
      },
      size: {
        default: "h-8 px-3 py-1.5",
        sm: "h-7 rounded-[6px] px-2.5 text-[12px]",
        lg: "h-10 rounded-[8px] px-4 text-[13.5px]",
        icon: "h-8 w-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
