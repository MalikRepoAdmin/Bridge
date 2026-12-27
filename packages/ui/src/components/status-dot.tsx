import { cva, type VariantProps } from "class-variance-authority";
import * as React from "react";
import { cn } from "../lib/utils";

const dotVariants = cva("inline-block size-1.5 shrink-0 rounded-full", {
  variants: {
    tone: {
      neutral: "bg-muted-foreground",
      brand: "bg-primary",
      success: "bg-success",
      warning: "bg-warning",
      danger: "bg-destructive",
    },
    pulse: { true: "animate-shimmer", false: "" },
  },
  defaultVariants: { tone: "neutral", pulse: false },
});

export interface StatusDotProps extends React.ComponentProps<"span">, VariantProps<typeof dotVariants> {}

export function StatusDot({ className, tone, pulse, ...props }: StatusDotProps) {
  return <span aria-hidden className={cn(dotVariants({ tone, pulse }), className)} {...props} />;
}
