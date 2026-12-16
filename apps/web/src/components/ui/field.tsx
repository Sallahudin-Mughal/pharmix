"use client";

import { useId, useRef, useState, type InputHTMLAttributes } from "react";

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
function EyeIcon({ off = false }: { off?: boolean }) {
  return off ? (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10.58 10.58a2 2 0 1 0 2.83 2.83" />
      <path d="M9.88 5.09A9.77 9.77 0 0 1 12 4.86c5 0 8.27 3.11 9.54 5.89a3.02 3.02 0 0 1 0 2.5 11.83 11.83 0 0 1-4.13 4.82" />
      <path d="M6.61 6.61A11.82 11.82 0 0 0 2.46 10.75a3.02 3.02 0 0 0 0 2.5C3.73 16.03 7 19.14 12 19.14c1.42 0 2.76-.25 4-.72" />
      <path d="m2 2 20 20" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.06 12.35a1 1 0 0 1 0-.7C3.42 8.51 7.2 5 12 5c4.8 0 8.58 3.51 9.94 6.65a1 1 0 0 1 0 .7C20.58 15.49 16.8 19 12 19c-4.8 0-8.58-3.51-9.94-6.65Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export function Field({ label, hint, error, className, type, ...props }: FieldProps) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [show, setShow] = useState(false);
  const isDate = type === "date";
  const isPassword = type === "password";
  const control = (
    <input
      ref={input}
      id={id}
      type={isPassword ? (show ? "text" : "password") : type}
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
        isPassword && "pr-11",
        className,
      )}
      {...props}
    />
  );

  const passwordControl = isPassword ? (
    <div className="relative">
      {control}
      <button
        type="button"
        aria-label={show ? "Hide password" : "Show password"}
        aria-pressed={show}
        disabled={props.disabled}
        onClick={() => setShow((v) => !v)}
        className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-md text-charcoal-500 hover:text-charcoal-800 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <EyeIcon off={show} />
      </button>
    </div>
  ) : (
    control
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
        passwordControl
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
