"use client";

import { useEffect, useState, type ComponentPropsWithRef } from "react";
import { cn } from "@/lib/cn";
import { SearchIcon } from "./icons";

export const SEARCH_DELAY_MS = 250;

export function useLocalSearch() {
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  useEffect(() => {
    if (!query.trim()) return;
    const timer = setTimeout(() => setTerm(query.trim().toLowerCase()), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [query]);

  function search(value: string) {
    setQuery(value);
    if (!value.trim()) setTerm("");
  }

  return { query, search, term };
}

export interface SearchFieldProps extends Omit<ComponentPropsWithRef<"input">, "type" | "size"> {
  label?: string;
  hint?: string;
}

export function SearchField({
  label,
  placeholder = label ?? "Search…",
  hint,
  className,
  ...input
}: SearchFieldProps) {
  return (
    <label className={cn("block min-w-0", className)}>
      {label && (
        <span className="mb-1.5 block text-small font-semibold text-charcoal-800">{label}</span>
      )}
      <span className="search-pill">
        <input
          {...input}
          type="search"
          aria-label={input["aria-label"] ?? label ?? placeholder}
          placeholder={placeholder}
          className="h-full min-w-0 flex-1 bg-transparent text-sm font-medium text-charcoal-900 placeholder:text-[#667085] focus:outline-none"
        />
        {hint && <kbd className="hidden text-xs text-charcoal-600 sm:block">{hint}</kbd>}
        <span className="search-lens" aria-hidden="true">
          <SearchIcon className="size-5" />
        </span>
      </span>
    </label>
  );
}
