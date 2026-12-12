"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ApiError, authApi } from "@/lib/api";

const IS_DEV = process.env.NODE_ENV !== "production";

export function LoginForm() {
  const router = useRouter();
  const [slug, setSlug] = useState(IS_DEV ? "al-shifa" : "");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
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
        <input
          name="password"
          type="password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          placeholder="••••••••"
          autoComplete="current-password"
          required
          className="h-11 w-full rounded-md border border-line-strong bg-white px-3.5 text-[15px] text-charcoal-900 shadow-xs transition duration-fast ease-soft placeholder:text-charcoal-400 focus:border-cobalt-500 focus:outline-none focus:ring-4 focus:ring-cobalt-50"
        />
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
