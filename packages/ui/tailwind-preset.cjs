/**
 * Tailwind preset for the Pharmix Soft UI system.
 * Every value resolves to a CSS variable from `tokens.css`, so the palette has
 * exactly one source of truth. Opacity modifiers (e.g. `bg-cobalt-500/10`) are
 * intentionally unsupported on these tokens — add an explicit token instead.
 *
 * @type {import('tailwindcss').Config}
 */
module.exports = {
  theme: {
    extend: {
      colors: {
        ivory: {
          50: "var(--ivory-50)",
          100: "var(--ivory-100)",
          200: "var(--ivory-200)",
          300: "var(--ivory-300)",
          400: "var(--ivory-400)",
          500: "var(--ivory-500)",
        },
        charcoal: {
          950: "var(--charcoal-950)",
          900: "var(--charcoal-900)",
          800: "var(--charcoal-800)",
          700: "var(--charcoal-700)",
          600: "var(--charcoal-600)",
          500: "var(--charcoal-500)",
          400: "var(--charcoal-400)",
        },
        cobalt: {
          50: "var(--cobalt-50)",
          100: "var(--cobalt-100)",
          200: "var(--cobalt-200)",
          300: "var(--cobalt-300)",
          400: "var(--cobalt-400)",
          500: "var(--cobalt-500)",
          600: "var(--cobalt-600)",
          700: "var(--cobalt-700)",
          800: "var(--cobalt-800)",
          900: "var(--cobalt-900)",
        },
        mist: {
          50: "var(--mist-50)",
          100: "var(--mist-100)",
          200: "var(--mist-200)",
          300: "var(--mist-300)",
          400: "var(--mist-400)",
        },
        success: {
          50: "var(--success-50)",
          500: "var(--success-500)",
        },
        warning: {
          50: "var(--warning-50)",
          500: "var(--warning-500)",
        },
        danger: {
          50: "var(--danger-50)",
          500: "var(--danger-500)",
        },
        line: {
          soft: "var(--line-soft)",
          strong: "var(--line-strong)",
        },
      },
      borderRadius: {
        xs: "var(--radius-xs)",
        sm: "var(--radius-sm)",
        md: "var(--radius-md)",
        lg: "var(--radius-lg)",
        xl: "var(--radius-xl)",
        "2xl": "var(--radius-2xl)",
        pill: "var(--radius-pill)",
      },
      boxShadow: {
        xs: "var(--shadow-xs)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
        lg: "var(--shadow-lg)",
        "inner-soft": "var(--shadow-inner-soft)",
        cobalt: "var(--shadow-cobalt)",
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
      },
      fontSize: {
        display: ["3rem", { lineHeight: "1.02", letterSpacing: "-0.035em" }],
        h1: ["2.25rem", { lineHeight: "1.1", letterSpacing: "-0.03em" }],
        h2: ["1.75rem", { lineHeight: "1.15", letterSpacing: "-0.02em" }],
        h3: ["1.25rem", { lineHeight: "1.3", letterSpacing: "-0.01em" }],
        body: ["0.9375rem", { lineHeight: "1.55" }],
        small: ["0.8125rem", { lineHeight: "1.5" }],
        micro: ["0.6875rem", { lineHeight: "1.4", letterSpacing: "0.09em" }],
      },
      backgroundImage: {
        "cobalt-glow": "linear-gradient(135deg, #1c74f4 0%, #0c5cec 55%, #044ccc 100%)",
        "ivory-sheen": "linear-gradient(180deg, #fdfcf6 0%, #faf9f0 55%, #f5f4e9 100%)",
      },
      transitionTimingFunction: {
        soft: "var(--ease-soft)",
      },
      transitionDuration: {
        fast: "140ms",
        base: "200ms",
        slow: "320ms",
      },
    },
  },
};
