"use client";

import { useState } from "react";

import { ActivityIcon, CompassIcon, HeartIcon, HomeIcon, UserIcon } from "./icons";
import { cn } from "@/lib/cn";

const ITEMS = [
  { key: "home", label: "Home", Icon: HomeIcon },
  { key: "explore", label: "Explore", Icon: CompassIcon },
  { key: "favorites", label: "Favorites", Icon: HeartIcon },
  { key: "activity", label: "Activity", Icon: ActivityIcon },
  { key: "profile", label: "Profile", Icon: UserIcon },
] as const;

export function BottomNav() {
  const [active, setActive] = useState<string>("home");

  return (
    <nav
      aria-label="Bottom navigation"
      className="grid grid-cols-5 border-t border-ivory-400/70 bg-ivory-50/95 px-2 pb-2 pt-1.5 backdrop-blur"
    >
      {ITEMS.map(({ key, label, Icon }) => {
        const selected = key === active;
        return (
          <button
            key={key}
            type="button"
            aria-current={selected ? "page" : undefined}
            onClick={() => setActive(key)}
            className={cn(
              "flex flex-col items-center gap-1 rounded-sm px-1 py-1.5 transition-colors duration-fast",
              selected ? "text-cobalt-500" : "text-charcoal-400 hover:text-charcoal-600",
            )}
          >
            <Icon className="size-[21px]" strokeWidth={selected ? 2.1 : 1.75} />
            <span className={cn("text-[11px]", selected ? "font-semibold" : "font-medium")}>
              {label}
            </span>
          </button>
        );
      })}
    </nav>
  );
}
