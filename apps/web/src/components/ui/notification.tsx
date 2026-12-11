import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export interface NotificationProps {
  title: string;
  body: string;
  icon?: ReactNode;
  action?: ReactNode;
  className?: string;
}

export function Notification({ title, body, icon, action, className }: NotificationProps) {
  return (
    <div
      role="status"
      className={cn(
        "flex items-start gap-3 rounded-lg border border-cobalt-200 bg-cobalt-50 p-4",
        className,
      )}
    >
      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-pill bg-white text-cobalt-600 shadow-xs">
        {icon}
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[15px] font-semibold text-charcoal-900">{title}</p>
        <p className="mt-0.5 text-small text-charcoal-600">{body}</p>
      </div>
      {action}
    </div>
  );
}
