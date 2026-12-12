import type { ReactNode } from "react";

import { BrandLink } from "@/components/brand";

export interface AuthShellProps {
  eyebrow: string;
  title: string;
  lead: string;
  children: ReactNode;
  footer?: ReactNode;
}

/**
 * One calm column for every auth screen. The card sits on ivory paper, with the
 * brand above it and a single footer link below.
 */
export function AuthShell({ eyebrow, title, lead, children, footer }: AuthShellProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-gradient-to-b from-ivory-50 via-ivory-100 to-ivory-200">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <BrandLink />
        <p className="hidden text-small text-charcoal-500 sm:block">
          Pharmacy software · retail + wholesale
        </p>
      </header>

      <main className="flex flex-1 items-start justify-center px-6 pb-16 pt-4 sm:items-center sm:pt-0">
        <div className="w-full max-w-[420px]">
          <div className="mb-6">
            <p className="eyebrow">{eyebrow}</p>
            <h1 className="mt-3 text-h1 font-extrabold text-charcoal-900">{title}</h1>
            <p className="mt-3 text-body text-charcoal-600">{lead}</p>
          </div>

          <div className="surface p-6 sm:p-7">{children}</div>

          {footer ? <div className="mt-5 text-center text-small">{footer}</div> : null}
        </div>
      </main>

      <footer className="mx-auto w-full max-w-6xl px-6 pb-6 text-center text-[12px] text-charcoal-500 sm:text-left">
        Pharmix · shared database, one row-level tenant boundary
      </footer>
    </div>
  );
}
