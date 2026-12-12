"use client";

import Link from "next/link";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ApiError, authApi } from "@/lib/api";

const IS_DEV = process.env.NODE_ENV !== "production";

export function ForgotPasswordForm() {
  const [slug, setSlug] = useState(IS_DEV ? "al-shifa" : "");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<{ message: string; devToken?: string } | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setBusy(true);

    try {
      setResult(await authApi.forgotPassword({ slug, email }));
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Could not reach the API. Is it running?",
      );
    } finally {
      setBusy(false);
    }
  }

  if (result) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-success-50 bg-success-50 px-3.5 py-3 text-small font-medium text-success-500">
          {result.message}
        </div>

        <p className="text-small leading-relaxed text-charcoal-600">
          In production this link arrives by email. Until a mail provider is connected, the
          development transport writes it to the API log.
        </p>

        {result.devToken ? (
          <Link
            href={`/reset-password?token=${encodeURIComponent(result.devToken)}`}
            className="inline-flex h-11 w-full items-center justify-center rounded-md bg-cobalt-glow px-5 text-[15px] font-semibold text-white shadow-cobalt"
          >
            Open reset link (development)
          </Link>
        ) : null}

        <Link
          href="/login"
          className="block text-center text-small font-semibold text-cobalt-600 hover:text-cobalt-700"
        >
          Back to sign in
        </Link>
      </div>
    );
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
        value={slug}
        onChange={(event) => setSlug(event.target.value)}
        placeholder="al-shifa"
        autoComplete="organization"
        autoCapitalize="none"
        spellCheck={false}
        required
      />

      <Field
        label="Email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="you@pharmacy.pk"
        autoComplete="email"
        required
      />

      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? "Sending…" : "Send reset link"}
      </Button>

      <Link
        href="/login"
        className="block text-center text-small font-semibold text-cobalt-600 hover:text-cobalt-700"
      >
        Back to sign in
      </Link>
    </form>
  );
}
