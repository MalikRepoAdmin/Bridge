import { Slot } from "radix-ui";
import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "../lib/utils";

export const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors duration-150 disabled:pointer-events-none disabled:bg-muted disabled:text-text-secondary disabled:border-border-strong [&_svg]:pointer-events-none [&_svg:not([class*='size-'])]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        /** CTA AI / agen / HITL (Cobalt). */
        ai: "bg-primary text-primary-foreground hover:bg-primary-hover",
        /** CTA utama non-AI (Dark Slate). */
        default: "bg-foreground text-background hover:bg-slate-800",
        secondary: "border border-border bg-card text-foreground hover:border-border-strong hover:bg-muted",
        ghost: "text-text-secondary hover:bg-muted hover:text-foreground",
        destructive: "bg-destructive-text text-destructive-foreground hover:bg-red-800",
        link: "h-auto p-0 text-primary underline-offset-4 hover:underline",
      },
      size: {
        default: "h-10 px-4",
        sm: "h-8 px-3 text-[13px]",
        lg: "h-11 px-5",
        icon: "size-10",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  },
);

export interface ButtonProps
  extends React.ComponentProps<"button">,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export function Button({ className, variant, size, asChild = false, ...props }: ButtonProps) {
  const Comp = asChild ? Slot.Root : "button";
  return <Comp data-slot="button" className={cn(buttonVariants({ variant, size }), className)} {...props} />;
}
