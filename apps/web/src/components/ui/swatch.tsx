import { cn } from "@/lib/cn";

export interface SwatchProps {
  token: string;
  hex: string;
  label?: string;
  /** Draw a hairline border for near-white swatches. */
  bordered?: boolean;
  className?: string;
}

export function Swatch({ token, hex, label, bordered = true, className }: SwatchProps) {
  return (
    <div className={cn("min-w-0", className)}>
      <div
        className={cn("h-16 rounded-lg", bordered && "border border-ivory-400/70")}
        style={{ backgroundColor: `var(--${token})` }}
        title={`${token} · ${hex}`}
      />
      <p className="mt-2 truncate text-[13px] font-semibold text-charcoal-800">{label ?? token}</p>
      <p className="tabular text-[12px] uppercase text-charcoal-500">{hex}</p>
    </div>
  );
}
