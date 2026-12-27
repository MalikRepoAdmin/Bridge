import { AnimatePresence, motion } from "motion/react";
import { CheckCircle2, Clock, Loader2, XCircle } from "lucide-react";
import * as React from "react";
import { cn } from "../lib/utils";

export type AsyncTaskState = "pending" | "processing" | "success" | "failed";

const CONFIG: Record<AsyncTaskState, { label: string; icon: React.ElementType; className: string; spin?: boolean }> = {
  pending: { label: "Menunggu", icon: Clock, className: "text-text-secondary" },
  processing: { label: "Sedang diproses", icon: Loader2, className: "text-primary-hover", spin: true },
  success: { label: "Berhasil", icon: CheckCircle2, className: "text-success-text" },
  failed: { label: "Gagal", icon: XCircle, className: "text-destructive-text" },
};

export interface AsyncTaskStatusProps extends Omit<React.ComponentProps<"span">, "children"> {
  status: AsyncTaskState;
  /** Menimpa label bawaan (Bahasa Indonesia). */
  label?: string;
}

export function AsyncTaskStatus({ status, label, className, ...props }: AsyncTaskStatusProps) {
  const { label: defaultLabel, icon: Icon, className: tone, spin } = CONFIG[status];
  return (
    <span
      role="status"
      aria-live="polite"
      data-status={status}
      className={cn("inline-flex items-center gap-1.5 text-sm font-medium", tone, className)}
      {...props}
    >
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={status}
          className="inline-flex"
          initial={{ opacity: 0, scale: 0.8 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.8 }}
          transition={{ duration: 0.15 }}
        >
          <Icon className={cn("size-4", spin && "animate-spin")} aria-hidden />
        </motion.span>
      </AnimatePresence>
      {label ?? defaultLabel}
    </span>
  );
}
