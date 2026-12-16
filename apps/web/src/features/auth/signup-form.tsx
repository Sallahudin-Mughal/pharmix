"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Field } from "@/components/ui/field";
import { buttonClass } from "@/components/ui/button";
import { ApiError, authApi } from "@/lib/api";

type SlugState = "idle" | "checking" | "available" | "taken" | "invalid";

function toSlug(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32)
    .replace(/-+$/g, "");
}

export function SignupForm() {
  const router = useRouter();
  const [businessName, setBusinessName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [slugState, setSlugState] = useState<SlugState>("idle");
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onBusinessName(value: string) {
    setBusinessName(value);
    if (!slugTouched) {
      setSlug(toSlug(value));
      setSlugState("idle");
    }
  }

  function onSlug(value: string) {
    setSlugTouched(true);
    setSlug(toSlug(value));
    setSlugState("idle");
  }

  async function checkSlug() {
    if (slug.length < 3) {
      setSlugState("invalid");
      return;
    }

    setSlugState("checking");
    try {
      const result = await authApi.checkSlug(slug);
      setSlugState(result.available ? "available" : "taken");
    } catch {
      setSlugState("idle");
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError(null);

    if (slugState === "taken") {
      setError("That pharmacy code is already taken. Choose another one.");
      return;
    }

    setBusy(true);
    try {
      await authApi.signup({ businessName, slug, fullName, email, password });
      router.replace("/app/onboarding");
    } catch (caught) {
      if (caught instanceof ApiError) {
        setError(caught.message);
      } else {
        setError("Could not reach the API. Is it running?");
      }
    } finally {
      setBusy(false);
    }
  }

  const slugHint =
    slugState === "checking"
      ? "Checking…"
      : slugState === "available"
        ? "Available."
        : slugState === "taken"
          ? "Already taken — try another code."
          : slugState === "invalid"
            ? "Use at least 3 letters or numbers."
            : "Lowercase letters, numbers and hyphens. Your team signs in with this.";

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      {error && (
        <section role="alert">
          <Banner status="error" title={error} />
        </section>
      )}

      <Field
        label="Pharmacy name"
        name="businessName"
        value={businessName}
        onChange={(event) => onBusinessName(event.target.value)}
        placeholder="Al-Shifa Pharmacy"
        autoComplete="organization"
        required
        minLength={2}
        maxLength={160}
      />

      <Field
        label="Pharmacy code"
        name="slug"
        value={slug}
        onChange={(event) => onSlug(event.target.value)}
        onBlur={() => void checkSlug()}
        placeholder="al-shifa"
        autoCapitalize="none"
        spellCheck={false}
        required
        hint={slugHint}
        error={slugState === "taken" ? "This code is already in use." : undefined}
      />

      <Field
        label="Your name"
        name="fullName"
        value={fullName}
        onChange={(event) => setFullName(event.target.value)}
        placeholder="Ayesha Khan"
        autoComplete="name"
        required
        minLength={2}
        maxLength={160}
      />

      <Field
        label="Email"
        name="email"
        type="email"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        placeholder="owner@pharmacy.pk"
        autoComplete="email"
        required
      />

      <Field
        label="Password"
        name="password"
        type="password"
        value={password}
        onChange={(event) => setPassword(event.target.value)}
        placeholder="At least 8 characters"
        autoComplete="new-password"
        required
        minLength={8}
        maxLength={128}
      />

      <Button
        type="submit"
        size="lg"
        width="100%"
        variant="primary"
        className={buttonClass("primary", "lg", "w-full")}
        isLoading={busy}
        label={busy ? "Creating your pharmacy…" : "Create pharmacy"}
      />
    </form>
  );
}
