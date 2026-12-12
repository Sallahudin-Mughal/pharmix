import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/features/auth/auth-shell";
import { LoginForm } from "@/features/auth/login-form";

export const metadata: Metadata = {
  title: "Sign in",
  description: "Sign in to your pharmacy on Pharmix.",
};

export default function LoginPage() {
  return (
    <AuthShell
      eyebrow="Welcome back"
      title="Sign in to Pharmix"
      lead="Your pharmacy code keeps each business separate — even though every pharmacy shares one database."
      footer={
        <>
          <span className="text-charcoal-600">New pharmacy? </span>
          <Link href="/signup" className="font-semibold text-cobalt-600 hover:text-cobalt-700">
            Create an account
          </Link>
        </>
      }
    >
      <LoginForm />
    </AuthShell>
  );
}
