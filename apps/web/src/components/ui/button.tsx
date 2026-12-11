import type { ButtonHTMLAttributes, ReactNode } from "react";

import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "mist" | "ghost";
type Size = "sm" | "md" | "lg";

const VARIANT: Record<Variant, string> = {
  primary: "bg-cobalt-glow text-white shadow-cobalt hover:brightness-[1.05] active:brightness-95",
  secondary: "bg-charcoal-900 text-ivory-50 shadow-sm hover:bg-charcoal-800",
  mist: "border border-mist-200 bg-mist-100 text-charcoal-800 hover:bg-mist-200",
  ghost: "text-charcoal-700 hover:bg-ivory-200",
};

const SIZE: Record<Size, string> = {
  sm: "h-9 gap-1.5 px-4 text-small",
  md: "h-11 gap-2 px-5 text-[15px]",
  lg: "h-12 gap-2.5 px-6 text-body",
};

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  leadingIcon?: ReactNode;
  trailingIcon?: ReactNode;
}

export function buttonClass(variant: Variant = "primary", size: Size = "md", extra?: string) {
  return cn(
    "inline-flex select-none items-center justify-center rounded-md font-semibold transition duration-base ease-soft",
    "disabled:pointer-events-none disabled:opacity-45",
    VARIANT[variant],
    SIZE[size],
    extra,
  );
}

export function Button({
  variant = "primary",
  size = "md",
  leadingIcon,
  trailingIcon,
  className,
  children,
  type = "button",
  ...props
}: ButtonProps) {
  return (
    <button type={type} className={buttonClass(variant, size, className)} {...props}>
      {leadingIcon}
      {children}
      {trailingIcon}
    </button>
  );
}
