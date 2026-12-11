"use client";

import { useState } from "react";

import { cn } from "@/lib/cn";

export interface TabsProps {
  items: string[];
  initialIndex?: number;
  label?: string;
}

export function Tabs({ items, initialIndex = 0, label = "Sections" }: TabsProps) {
  const [active, setActive] = useState(initialIndex);

  return (
    <div
      role="tablist"
      aria-label={label}
      className="flex flex-wrap items-center gap-8 border-b border-line-soft"
    >
      {items.map((item, index) => {
        const selected = index === active;
        return (
          <button
            key={item}
            role="tab"
            type="button"
            aria-selected={selected}
            onClick={() => setActive(index)}
            className={cn(
              "relative pb-3 text-[15px] transition-colors duration-fast ease-soft",
              selected
                ? "font-semibold text-charcoal-900"
                : "text-charcoal-500 hover:text-charcoal-700",
            )}
          >
            {item}
            <span
              className={cn(
                "absolute inset-x-0 -bottom-px h-0.5 rounded-pill bg-cobalt-500 transition-opacity duration-fast",
                selected ? "opacity-100" : "opacity-0",
              )}
            />
          </button>
        );
      })}
    </div>
  );
}
