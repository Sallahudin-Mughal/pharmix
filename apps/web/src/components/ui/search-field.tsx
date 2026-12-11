import { SearchIcon } from "./icons";
import { cn } from "@/lib/cn";

export interface SearchFieldProps {
  placeholder?: string;
  hint?: string;
  className?: string;
  defaultValue?: string;
}

/**
 * 44 px, ivory fill, 1 px warm border, cobalt focus ring.
 * Uncontrolled on purpose: the study page does not need state.
 */
export function SearchField({
  placeholder = "Search something…",
  hint,
  className,
  defaultValue,
}: SearchFieldProps) {
  return (
    <label
      className={cn(
        "group relative flex h-11 items-center gap-2.5 rounded-md border border-ivory-400 bg-ivory-50 pl-3.5 pr-3",
        "transition duration-fast ease-soft focus-within:border-cobalt-300 focus-within:ring-2 focus-within:ring-cobalt-200",
        className,
      )}
    >
      <SearchIcon className="size-[18px] shrink-0 text-charcoal-400 group-focus-within:text-cobalt-500" />
      <input
        type="search"
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="h-full w-full bg-transparent text-body text-charcoal-800 placeholder:text-charcoal-400 focus:outline-none"
      />
      {hint ? (
        <kbd className="hidden shrink-0 rounded-xs border border-ivory-400 bg-white px-1.5 py-0.5 font-sans text-[11px] font-semibold text-charcoal-500 sm:block">
          {hint}
        </kbd>
      ) : null}
      <span className="sr-only">{placeholder}</span>
    </label>
  );
}
