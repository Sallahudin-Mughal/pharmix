"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ApiError, authApi } from "@/lib/api";

const IS_DEV = process.env.NODE_ENV !== "production";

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

export function LoginForm() {
  const router = useRouter();
  const [slug, setSlug] = useState(IS_DEV ? "al-shifa" : "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    try {
      await authApi.login({ slug, email, password });
      router.replace("/app");
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Could not reach the API. Is it running?",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error ? (
        <div
          role="alert"
          className="rounded-md border border-danger-50 bg-danger-50 px-3.5 py-3 text-small font-medium text-danger-500"
        >
          {error}
        </div>
      ) : null}

      <Field
        label="Pharmacy code"
        name="slug"
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
        placeholder="al-shifa"
        autoComplete="organization"
        autoCapitalize="none"
        spellCheck={false}
        hint="The short code your pharmacy signed up with."
        required
      />

      <Field
        label="Email"
        name="email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@pharmacy.pk"
        autoComplete="email"
        required
      />

      <div className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="text-small font-semibold text-charcoal-800">Password</span>
          <Link
            href="/forgot-password"
            className="text-[12px] font-semibold text-cobalt-600 hover:text-cobalt-700"
          >
            Forgot password?
          </Link>
        </div>
        <div className="relative">
          <input
            name="password"
            type={showPassword ? "text" : "password"}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="••••••••"
            autoComplete="current-password"
            required
            className="h-11 w-full rounded-md border border-line-strong bg-white px-3.5 pr-11 text-[15px] text-charcoal-900 shadow-xs transition duration-fast ease-soft placeholder:text-charcoal-400 focus:border-cobalt-500 focus:outline-none focus:ring-4 focus:ring-cobalt-50"
          />
          <button
            type="button"
            aria-label={showPassword ? "Hide password" : "Show password"}
            aria-pressed={showPassword}
            onClick={() => setShowPassword((v) => !v)}
            className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-md text-charcoal-500 hover:text-charcoal-800"
          >
            <EyeIcon off={showPassword} />
          </button>
        </div>
      </div>

      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </Button>

      {IS_DEV ? (
        <div className="rounded-md border border-line-soft bg-ivory-50 px-3.5 py-3">
          <p className="text-[12px] font-semibold text-charcoal-700">Local demo</p>
          <p className="mt-1 text-[12px] leading-relaxed text-charcoal-500">
            al-shifa · owner@alshifa.test · Pharmix#2026
          </p>
          <button
            type="button"
            className="mt-2 text-[12px] font-semibold text-cobalt-600 hover:text-cobalt-700"
            onClick={() => {
              setSlug("al-shifa");
              setEmail("owner@alshifa.test");
              setPassword("Pharmix#2026");
            }}
          >
            Fill demo credentials
          </button>
        </div>
      ) : null}
    </form>
  );
}
