"use client";

import { useId, useRef, type InputHTMLAttributes } from "react";

import { cn } from "@/lib/cn";
import { DateCalendar } from "./date-calendar";

export function RequiredMark() {
  return (
    <span aria-hidden="true" className="text-danger-500">
      *
    </span>
  );
}

export interface FieldProps extends Omit<InputHTMLAttributes<HTMLInputElement>, "id"> {
  label: string;
  hint?: string;
  error?: string;
}

/**
 * Labelled input. One border, one focus ring — no nested surfaces.
 */
export function Field({ label, hint, error, className, ...props }: FieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const isDate = props.type === "date";
  const control = (
    <input
      ref={input}
      id={id}
      aria-invalid={error ? true : undefined}
      aria-describedby={hint || error ? `${id}-hint` : undefined}
      className={cn(
        "h-11 w-full rounded-md border bg-white px-3.5 text-[15px] text-charcoal-900 shadow-xs",
        "placeholder:text-charcoal-400",
        "transition duration-fast ease-soft focus:outline-none focus:ring-4",
        error
          ? "border-danger-500 focus:border-danger-500 focus:ring-danger-50"
          : "border-line-strong focus:border-cobalt-500 focus:ring-cobalt-50",
        "disabled:cursor-not-allowed disabled:bg-ivory-100 disabled:text-charcoal-500",
        isDate && "date-field-input block min-w-0 appearance-none pr-11",
        className,
      )}
      {...props}
    />
  );

  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-small font-semibold text-charcoal-800">
        {label} {props.required && !props.readOnly && <RequiredMark />}
      </label>

      {isDate ? (
        <DateCalendar
          input={input}
          label={label}
          disabled={props.disabled || props.readOnly}
          required={props.required}
          minDate={props.min}
          maxDate={props.max}
        >
          {control}
        </DateCalendar>
      ) : (
        control
      )}

      {error ? (
        <p id={`${id}-hint`} className="text-[12px] font-medium text-danger-500">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="text-[12px] text-charcoal-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
