import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn("skeleton-block block rounded-md", className)} />;
}

const widths = ["w-4/5", "w-3/5", "w-2/3", "w-3/4", "w-1/2"];

export function SkeletonRows({
  columns,
  rows = 5,
  compact = false,
  label,
}: {
  columns: number;
  rows?: number;
  compact?: boolean;
  label?: string;
}) {
  return Array.from({ length: rows }, (_, row) => (
    <tr
      key={row}
      aria-hidden={row !== 0 || !label}
      className="border-b border-line-soft last:border-b-0"
    >
      {Array.from({ length: columns }, (_, column) => (
        <td key={column} className={compact ? "px-2 py-4 sm:px-4" : "px-4 py-4"}>
          {row === 0 && column === 0 && label && (
            <span role="status" className="sr-only">
              {label}
            </span>
          )}
          <Skeleton
            className={cn("h-3 min-w-5 max-w-40", widths[(row + column) % widths.length])}
          />
        </td>
      ))}
    </tr>
  ));
}

export function LoadingRegion({
  label,
  children,
  className,
}: {
  label: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <span role="status" className="sr-only">
        {label}
      </span>
      <div aria-hidden="true">{children}</div>
    </div>
  );
}

export function LoadingSkeleton({
  label,
  variant = "table",
  className,
  rows,
  columns = 5,
  toolbar = false,
}: {
  label: string;
  variant?: "table" | "dashboard" | "products" | "form";
  className?: string;
  rows?: number;
  columns?: number;
  toolbar?: boolean;
}) {
  return (
    <LoadingRegion label={label} className={className}>
      {toolbar && (
        <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-3">
            <Skeleton className="h-7 w-40 max-w-full sm:w-56" />
            <Skeleton className="h-3 w-56 max-w-full sm:w-80" />
          </div>
          <Skeleton className="h-10 w-24 shrink-0" />
        </div>
      )}
      {variant === "table" && (
        <div className="surface min-w-0 overflow-hidden">
          <table className="w-full table-fixed">
            <tbody>
              <tr className="border-b border-line-soft bg-mist-50">
                {Array.from({ length: columns }, (_, column) => (
                  <td key={column} className="px-2 py-4 sm:px-4">
                    <Skeleton className="h-2.5 w-2/3 max-w-24" />
                  </td>
                ))}
              </tr>
              <SkeletonRows columns={columns} rows={rows} compact />
            </tbody>
          </table>
        </div>
      )}
      {variant === "dashboard" && (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {Array.from({ length: 4 }, (_, card) => (
              <div key={card} className="surface min-w-0 space-y-4 p-4">
                <Skeleton className="h-3 w-20 max-w-full" />
                <Skeleton className="h-7 w-28 max-w-full" />
                <Skeleton className="h-2.5 w-3/5" />
              </div>
            ))}
          </div>
          <div className="grid gap-4 xl:grid-cols-[2fr_1fr]">
            <div className="surface p-5">
              <Skeleton className="h-4 w-40" />
              <div className="mt-5 flex h-32 items-end gap-3 border-b border-line-soft sm:gap-5">
                {["h-1/3", "h-1/2", "h-2/5", "h-2/3", "h-1/2", "h-4/5", "h-3/5", "h-full"].map(
                  (height, bar) => (
                    <Skeleton key={bar} className={cn("min-w-0 flex-1 rounded-b-none", height)} />
                  ),
                )}
              </div>
            </div>
            <div className="surface space-y-4 p-5">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-3 w-full" />
              <Skeleton className="h-3 w-3/4" />
              <Skeleton className="h-3 w-5/6" />
            </div>
          </div>
        </div>
      )}
      {variant === "products" && (
        <div className="grid max-h-[60dvh] grid-cols-[repeat(auto-fill,minmax(min(144px,100%),1fr))] gap-2.5 overflow-hidden p-1 sm:grid-cols-[repeat(auto-fill,minmax(158px,1fr))] lg:max-h-[max(420px,calc(100dvh-320px))]">
          {Array.from({ length: rows ?? 8 }, (_, card) => (
            <div key={card} className="rounded-xl border border-line-soft bg-white p-3">
              <Skeleton className="h-6 w-16" />
              <Skeleton className="mt-3 h-3.5 w-4/5" />
              <Skeleton className="mt-2 h-2.5 w-3/5" />
              <Skeleton className="mt-3 h-2.5 w-14" />
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-line-soft pt-2">
                <Skeleton className="h-3 w-16" />
                <Skeleton className="size-7 shrink-0 rounded-full" />
              </div>
            </div>
          ))}
        </div>
      )}
      {variant === "form" && (
        <div className="grid gap-4 sm:grid-cols-2">
          {Array.from({ length: rows ?? 4 }, (_, field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-3 w-24" />
              <Skeleton className="h-11 w-full" />
            </div>
          ))}
        </div>
      )}
    </LoadingRegion>
  );
}
