"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { ApiError, authApi } from "@/lib/api";
import { cn } from "@/lib/cn";

type Strength = {
  score: 0 | 1 | 2 | 3 | 4;
  label: "Too weak" | "Weak" | "Fair" | "Good" | "Strong";
  tone: "danger" | "warning" | "cobalt" | "success";
  checks: { id: string; label: string; met: boolean }[];
};

function assessPassword(password: string): Strength {
  const checks = [
    { id: "length", label: "At least 8 characters", met: password.length >= 8 },
    { id: "lower", label: "A lowercase letter", met: /[a-z]/.test(password) },
    { id: "upper", label: "An uppercase letter", met: /[A-Z]/.test(password) },
    { id: "number", label: "A number", met: /\d/.test(password) },
    { id: "symbol", label: "A symbol", met: /[^A-Za-z0-9]/.test(password) },
  ];
  const metCount = checks.filter((check) => check.met).length;
  const long = password.length >= 12;
  const score =
    password.length === 0
      ? 0
      : metCount <= 2
        ? 1
        : metCount === 3
          ? 2
          : metCount === 4 && !long
            ? 3
            : 4;

  const labels = ["Too weak", "Weak", "Fair", "Good", "Strong"] as const;
  const tones = ["danger", "danger", "warning", "cobalt", "success"] as const;
  return { score, label: labels[score], tone: tones[score], checks };
}

const strengthBar: Record<Strength["tone"], string> = {
  danger: "bg-danger-500",
  warning: "bg-warning-500",
  cobalt: "bg-cobalt-500",
  success: "bg-success-500",
};

const strengthText: Record<Strength["tone"], string> = {
  danger: "text-danger-500",
  warning: "text-warning-500",
  cobalt: "text-cobalt-600",
  success: "text-success-500",
};

function PasswordStrength({ password }: { password: string }) {
  const strength = useMemo(() => assessPassword(password), [password]);
  const active = password.length > 0;

  return (
    <div className="space-y-3 rounded-lg border border-line-soft bg-ivory-50/80 px-4 py-3.5">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[12px] font-semibold uppercase tracking-[0.06em] text-charcoal-500">
          Password strength
        </p>
        <p
          className={cn(
            "text-small font-semibold tabular-nums transition-colors duration-150 ease-soft",
            active ? strengthText[strength.tone] : "text-charcoal-400",
          )}
          aria-live="polite"
        >
          {active ? strength.label : "Start typing"}
        </p>
      </div>

      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            className={cn(
              "h-1.5 rounded-pill transition-colors duration-200 ease-soft",
              active && strength.score >= step ? strengthBar[strength.tone] : "bg-line-soft",
            )}
          />
        ))}
      </div>

      <ul className="grid gap-1.5 sm:grid-cols-2" aria-label="Password requirements">
        {strength.checks.map((check) => {
          const done = active && check.met;
          return (
            <li key={check.id} className="flex items-center gap-2 text-[13px]">
              <span
                aria-hidden="true"
                className={cn(
                  "inline-flex size-4 shrink-0 items-center justify-center rounded-full border transition-colors duration-150 ease-soft",
                  done
                    ? "border-success-500 bg-success-50 text-success-500"
                    : "border-line-strong bg-white text-transparent",
                )}
              >
                <svg
                  viewBox="0 0 12 12"
                  className="size-2.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M2.5 6.2 4.8 8.5 9.5 3.5" />
                </svg>
              </span>
              <span
                className={cn(
                  "transition-colors duration-150 ease-soft",
                  done ? "text-charcoal-800" : "text-charcoal-500",
                )}
              >
                {check.label}
              </span>
              <span className="sr-only">{done ? "met" : "not met"}</span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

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

  const mismatch = confirm.length > 0 && password !== confirm;
  const strength = useMemo(() => assessPassword(password), [password]);
  const canSubmit =
    token.length > 0 && password.length >= 8 && confirm.length >= 8 && !mismatch && !busy;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);

    if (password !== confirm) {
      setError("The two passwords do not match.");
      return;
    }
    if (strength.score < 2) {
      setError("Choose a stronger password before joining.");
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
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Checking invitation">
        <div className="h-4 w-40 animate-pulse rounded bg-mist-100" />
        <div className="h-11 w-full animate-pulse rounded-md bg-mist-100" />
        <div className="h-11 w-full animate-pulse rounded-md bg-mist-100" />
      </div>
    );
  }

  if (!token) {
    return (
      <div className="space-y-5">
        <div
          role="alert"
          className="rounded-lg border border-warning-100 bg-warning-50 px-4 py-3.5 text-small text-warning-700"
        >
          <p className="font-semibold text-charcoal-900">This invitation link is missing.</p>
          <p className="mt-1 text-charcoal-600">
            Ask your pharmacy owner to send a new invitation.
          </p>
        </div>
        <Link
          href="/login"
          className="inline-flex text-small font-semibold text-cobalt-600 underline-offset-4 transition-colors duration-150 ease-soft [@media(hover:hover)]:hover:text-cobalt-700 [@media(hover:hover)]:hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-cobalt-500"
        >
          Go to sign in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="space-y-5" noValidate>
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-danger-100 bg-danger-50 px-4 py-3.5 text-small font-medium text-danger-600"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-4">
        <Field
          label="Your name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          placeholder="The name your team will see"
          autoComplete="name"
          maxLength={160}
          hint=""
        />

        <div className="space-y-3">
          <Field
            label="Create a password"
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="At least 8 characters"
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={128}
          />
          <PasswordStrength password={password} />
        </div>

        <Field
          label="Confirm password"
          type="password"
          value={confirm}
          onChange={(event) => setConfirm(event.target.value)}
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          error={mismatch ? "Passwords do not match." : undefined}
        />
      </div>

      <div className="space-y-3 pt-1">
        <Button
          type="submit"
          size="lg"
          className="w-full [-webkit-tap-highlight-color:transparent]"
          disabled={!canSubmit}
        >
          {busy ? "Joining workspace…" : "Join workspace"}
        </Button>
        <p className="text-center text-[12px] leading-5 text-charcoal-500">
          This invitation link works once and expires after 7 days.
        </p>
      </div>
    </form>
  );
}
