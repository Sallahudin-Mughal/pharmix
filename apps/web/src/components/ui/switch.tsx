"use client";

import { useId, useState } from "react";

import { cn } from "@/lib/cn";

export interface SwitchProps {
  label: string;
  description?: string;
  defaultChecked?: boolean;
  disabled?: boolean;
}

export function Switch({ label, description, defaultChecked = false, disabled }: SwitchProps) {
  const [checked, setChecked] = useState(defaultChecked);
  const id = useId();

  return (
    <div className="flex items-start justify-between gap-6">
      <div className="min-w-0">
        <label htmlFor={id} className="block text-[15px] font-semibold text-charcoal-800">
          {label}
        </label>
        {description ? <p className="mt-1 text-small text-charcoal-600">{description}</p> : null}
      </div>

      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => setChecked((value) => !value)}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-pill transition-colors duration-base ease-soft",
          "disabled:cursor-not-allowed disabled:opacity-45",
          checked ? "bg-cobalt-500" : "bg-ivory-500",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-5 rounded-pill bg-white shadow-sm transition-[left] duration-base ease-soft",
            checked ? "left-[22px]" : "left-0.5",
          )}
        />
      </button>
    </div>
  );
}
