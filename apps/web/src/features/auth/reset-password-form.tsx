"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ApiError, authApi } from "@/lib/api";

export function ResetPasswordForm() {
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get("token") ?? "";
    setToken(value);
    setReady(true);
  }, []);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }

    setBusy(true);
    try {
      await authApi.resetPassword({ token, password });
      setDone(true);
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Could not reach the API. Is it running?",
      );
    } finally {
      setBusy(false);
    }
  }

  if (!ready) {
    return <p className="text-small text-charcoal-500">Checking the link…</p>;
  }

  if (!token) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-warning-50 bg-warning-50 px-3.5 py-3 text-small font-medium text-warning-500">
          This page needs a reset token from your email link.
        </div>
        <Link
          href="/forgot-password"
          className="block text-center text-small font-semibold text-cobalt-600 hover:text-cobalt-700"
        >
          Request a new link
        </Link>
      </div>
    );
  }

  if (done) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-success-50 bg-success-50 px-3.5 py-3 text-small font-medium text-success-500">
          Password updated. Every existing session has been signed out.
        </div>
        <Link
          href="/login"
          className="inline-flex h-11 w-full items-center justify-center rounded-md bg-cobalt-glow px-5 text-[15px] font-semibold text-white shadow-cobalt"
        >
          Sign in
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
        label="New password"
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder="At least 8 characters"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={128}
      />

      <Field
        label="Confirm new password"
        type="password"
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={128}
      />

      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? "Updating…" : "Set new password"}
      </Button>
    </form>
  );
}
