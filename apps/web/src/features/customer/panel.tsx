"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { DialogClose } from "@/components/ui/dialog-close";

/**
 * Modal shell shared by the customer screens. Keeps one border and one
 * scroll area, matching the purchasing dialogs.
 */
export function Panel({
  title,
  close,
  busy,
  children,
  footer,
  wide = false,
}: {
  title: string;
  close: () => void;
  busy?: boolean;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = ref.current!;
    const overflow = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      className={
        (wide ? "max-w-5xl " : "max-w-2xl ") +
        "m-auto w-[calc(100%-1.5rem)] overflow-hidden rounded-xl bg-white p-0 text-charcoal-800 shadow-xl backdrop:bg-charcoal-900/50 backdrop:backdrop-blur-sm"
      }
      onCancel={(event) => {
        event.preventDefault();
        if (!busy) close();
      }}
    >
      <div className="flex max-h-[90dvh] flex-col">
        <header className="flex shrink-0 items-center justify-between border-b border-line-soft px-5 py-4">
          <h2 className="min-w-0 text-h3 font-bold [overflow-wrap:anywhere]">{title}</h2>
          <DialogClose disabled={busy} onClick={close} />
        </header>
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto overscroll-contain p-5">
          {children}
        </div>
        {footer && <footer className="shrink-0 border-t border-line-soft p-4">{footer}</footer>}
      </div>
    </dialog>
  );
}
