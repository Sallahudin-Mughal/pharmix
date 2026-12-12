"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ApiError, authApi } from "@/lib/api";

export function AcceptInviteForm() {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [ready, setReady] = useState(false);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setToken(new URLSearchParams(window.location.search).get("token") ?? "");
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
      await authApi.acceptInvite({
        token,
        password,
        ...(fullName.trim() ? { fullName: fullName.trim() } : {}),
      });
      router.replace("/app");
    } catch (caught) {
      setError(
        caught instanceof ApiError ? caught.message : "Could not reach the API. Is it running?",
      );
      setBusy(false);
    }
  }

  if (!ready) {
    return <p className="text-small text-charcoal-500">Checking the invitation…</p>;
  }

  if (!token) {
    return (
      <div className="space-y-4">
        <div className="rounded-md border border-warning-50 bg-warning-50 px-3.5 py-3 text-small font-medium text-warning-500">
          This page needs an invitation link. Ask your pharmacy owner to invite you again.
        </div>
        <Link
          href="/login"
          className="block text-center text-small font-semibold text-cobalt-600 hover:text-cobalt-700"
        >
          Go to sign in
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
        label="Your name"
        value={fullName}
        onChange={(event) => setFullName(event.target.value)}
        placeholder="Optional — keep the name your team knows"
        autoComplete="name"
        maxLength={160}
      />

      <Field
        label="Password"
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
        label="Confirm password"
        type="password"
        value={confirm}
        onChange={(event) => setConfirm(event.target.value)}
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={128}
      />

      <Button type="submit" size="lg" className="w-full" disabled={busy}>
        {busy ? "Joining…" : "Join the workspace"}
      </Button>
    </form>
  );
}
