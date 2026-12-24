import { useLayoutEffect, useRef, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { TrashIcon } from "@/components/ui/icons";
import { DialogClose } from "@/components/ui/dialog-close";

export function PurchaseDialog({
  title,
  submitLabel,
  busy,
  error,
  onClose,
  onSubmit,
  children,
  wide = false,
  destructive = false,
}: {
  title: string;
  submitLabel: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (data: FormData) => void;
  children: ReactNode;
  wide?: boolean;
  destructive?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const modal = ref.current!;
    const overflow = document.body.style.overflow;
    modal.showModal();
    modal.querySelector<HTMLInputElement>('input:not([type="hidden"]):not([readonly])')?.focus();
    document.body.style.overflow = "hidden";
    return () => {
      modal.close();
      document.body.style.overflow = overflow;
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="purchase-title"
      className={
        (wide ? "max-w-4xl " : "max-w-xl ") +
        "m-auto w-[calc(100%-1.5rem)] overflow-hidden rounded-xl bg-white p-0 text-charcoal-800 shadow-xl backdrop:bg-charcoal-900/50 backdrop:backdrop-blur-sm"
      }
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
    >
      <form
        className="flex max-h-[90dvh] flex-col"
        onSubmit={(e) => {
          e.preventDefault();
          if (!busy) onSubmit(new FormData(e.currentTarget));
        }}
      >
        <header className="flex shrink-0 items-center justify-between border-b border-line-soft px-5 py-4">
          <h2 id="purchase-title" className="text-h3 font-bold">
            {title}
          </h2>
          <DialogClose onClick={onClose} />
        </header>
        <div className="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-5">{children}</div>
        <footer className="shrink-0 border-t border-line-soft p-4">
          {error && (
            <p role="alert" className="mb-3 max-h-20 overflow-auto text-small text-danger-500">
              {error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={busy}
              leadingIcon={destructive ? <TrashIcon /> : undefined}
              className={destructive ? "bg-none bg-danger-500 shadow-none" : undefined}
            >
              {busy ? "Saving…" : submitLabel}
            </Button>
          </div>
        </footer>
      </form>
    </dialog>
  );
}
