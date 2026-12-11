"use client";

import { useId, useState } from "react";

import { CheckIcon } from "./icons";
import { cn } from "@/lib/cn";

export interface CheckboxProps {
  label: string;
  description?: string;
  defaultChecked?: boolean;
  disabled?: boolean;
}

export function Checkbox({ label, description, defaultChecked = false, disabled }: CheckboxProps) {
  const [checked, setChecked] = useState(defaultChecked);
  const id = useId();

  return (
    <div className="flex items-start gap-2.5">
      <span className="relative mt-0.5 flex size-[18px] shrink-0 items-center justify-center">
        <input
          id={id}
          type="checkbox"
          checked={checked}
          disabled={disabled}
          onChange={(event) => setChecked(event.target.checked)}
          className="peer size-[18px] cursor-pointer appearance-none rounded-xs border border-ivory-500 bg-white transition duration-fast ease-soft checked:border-cobalt-500 checked:bg-cobalt-500 disabled:cursor-not-allowed disabled:opacity-45"
        />
        <CheckIcon
          className={cn(
            "pointer-events-none absolute size-3.5 text-white transition-opacity duration-fast",
            checked ? "opacity-100" : "opacity-0",
          )}
          strokeWidth={3}
        />
      </span>

      <div className="min-w-0">
        <label htmlFor={id} className="block cursor-pointer text-[15px] text-charcoal-800">
          {label}
        </label>
        {description ? <p className="mt-0.5 text-small text-charcoal-600">{description}</p> : null}
      </div>
    </div>
  );
}
