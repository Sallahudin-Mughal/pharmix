import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

export interface SectionProps {
  id?: string;
  eyebrow?: string;
  title?: string;
  lead?: string;
  children: ReactNode;
  className?: string;
  headerClassName?: string;
}

export function Section({
  id,
  eyebrow,
  title,
  lead,
  children,
  className,
  headerClassName,
}: SectionProps) {
  return (
    <section id={id} className={cn("scroll-mt-24 py-16 sm:py-20", className)}>
      {(eyebrow || title || lead) && (
        <header className={cn("mb-10 max-w-2xl", headerClassName)}>
          {eyebrow ? <p className="eyebrow">{eyebrow}</p> : null}
          {title ? <h2 className="mt-3 text-h2 font-bold text-charcoal-900">{title}</h2> : null}
          {lead ? <p className="mt-3 text-body text-charcoal-600">{lead}</p> : null}
        </header>
      )}
      {children}
    </section>
  );
}

export function SectionDivider() {
  return <div className="rule" aria-hidden="true" />;
}
