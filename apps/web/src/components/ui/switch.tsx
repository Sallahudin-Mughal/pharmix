"use client";

import { useId, useState } from "react";

import { cn } from "@/lib/cn";

export interface SwitchProps {
  label: string;
  description?: string;
  /** Uncontrolled initial value. Ignored when `checked` is provided. */
  defaultChecked?: boolean;
  /** Controlled value. Pair with `onCheckedChange`. */
  checked?: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
}

export function Switch({
  label,
  description,
  defaultChecked = false,
  checked,
  onCheckedChange,
  disabled,
}: SwitchProps) {
  const [internal, setInternal] = useState(defaultChecked);
  const isControlled = checked !== undefined;
  const value = isControlled ? checked : internal;
  const id = useId();

  function toggle() {
    const next = !value;
    if (!isControlled) {
      setInternal(next);
    }
    onCheckedChange?.(next);
  }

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
        aria-checked={value}
        aria-label={label}
        disabled={disabled}
        onClick={toggle}
        className={cn(
          "relative h-6 w-11 shrink-0 rounded-pill transition-colors duration-base ease-soft",
          "disabled:cursor-not-allowed disabled:opacity-45",
          value ? "bg-cobalt-500" : "bg-ivory-500",
        )}
      >
        <span
          className={cn(
            "absolute top-0.5 size-5 rounded-pill bg-white shadow-sm transition-[left] duration-base ease-soft",
            value ? "left-[22px]" : "left-0.5",
          )}
        />
      </button>
    </div>
  );
}
