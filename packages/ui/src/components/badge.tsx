import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "../lib/utils";

export const badgeVariants = cva(
  "inline-flex shrink-0 items-center justify-center rounded-md border font-medium leading-4 whitespace-nowrap transition-colors [&_svg]:pointer-events-none [&_svg]:size-3.5 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        success: "border-success-border bg-success-bg text-success-text",
        destructive: "border-destructive-border bg-destructive-bg text-destructive-text",
        info: "border-primary-border bg-primary-soft text-primary",
        warning: "border-warning-border bg-warning-bg text-warning-text",
        neutral: "border-border-strong bg-muted text-text-secondary",
        outline: "border-border bg-card text-foreground",
      },
      size: {
        default: "gap-1.5 px-2.5 py-1 text-xs",
        sm: "gap-1 px-2 py-0.5 text-xs",
        icon: "size-7 p-0",
      },
      mono: { true: "font-mono text-[11px]", false: "" },
    },
    defaultVariants: { variant: "neutral", size: "default", mono: false },
  },
);

export interface BadgeProps extends React.ComponentProps<"span">, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, size, mono, ...props }: BadgeProps) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant, size, mono }), className)}
      {...props}
    />
  );
}
