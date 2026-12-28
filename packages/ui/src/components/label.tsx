import { Label as LabelPrimitive } from "radix-ui";
import * as React from "react";
import { cn } from "../lib/utils";

export function Label({ className, ...props }: React.ComponentProps<typeof LabelPrimitive.Root>) {
  return (
    <LabelPrimitive.Root
      data-slot="label"
      className={cn("text-xs font-medium leading-4 text-text-secondary peer-disabled:opacity-60", className)}
      {...props}
    />
  );
}
