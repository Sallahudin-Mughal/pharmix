export interface ProgressProps {
  value: number;
  label?: string;
  caption?: string;
}

export function Progress({ value, label, caption }: ProgressProps) {
  const clamped = Math.min(100, Math.max(0, Math.round(value)));

  return (
    <div className="w-full">
      {label ? (
        <div className="mb-2 flex items-baseline justify-between gap-4">
          <span className="text-[15px] font-semibold text-charcoal-800">{label}</span>
          <span className="tabular text-small font-medium text-charcoal-600">{clamped}%</span>
        </div>
      ) : null}

      <div
        role="progressbar"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={label ?? "Progress"}
        className="h-2 w-full overflow-hidden rounded-pill bg-mist-100"
      >
        <div
          className="h-full rounded-pill bg-cobalt-500 transition-[width] duration-slow ease-soft"
          style={{ width: `${clamped}%` }}
        />
      </div>

      {caption ? <p className="mt-2 text-small text-charcoal-600">{caption}</p> : null}
    </div>
  );
}
