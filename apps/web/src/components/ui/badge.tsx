import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

type Tone = "cobalt" | "success" | "warning" | "danger" | "neutral";

const TONE: Record<Tone, string> = {
  cobalt: "bg-cobalt-50 text-cobalt-700 border-cobalt-200",
  success: "bg-success-50 text-success-500 border-success-50",
  warning: "bg-warning-50 text-warning-500 border-warning-50",
  danger: "bg-danger-50 text-danger-500 border-danger-50",
  neutral: "bg-ivory-200 text-charcoal-600 border-ivory-400",
};

export interface BadgeProps {
  tone?: Tone;
  children: ReactNode;
  className?: string;
}

export function Badge({ tone = "neutral", children, className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-pill border px-2.5 py-1 text-[12px] font-semibold",
        TONE[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}
