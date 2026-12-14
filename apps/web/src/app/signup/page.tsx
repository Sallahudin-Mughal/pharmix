import type { Metadata } from "next";
import Link from "next/link";

import { AuthShell } from "@/features/auth/auth-shell";
import { SignupForm } from "@/features/auth/signup-form";

export const metadata: Metadata = {
  title: "Create a pharmacy",
  description: "Create your pharmacy on Pharmix: business, owner account and tenant boundary.",
};

export default function SignupPage() {
  return (
    <AuthShell
      eyebrow="Start a pharmacy"
      title="Create your pharmacy"
      lead="Set up your owner account first. You can add branches and import stock after signup."
      footer={
        <>
          <span className="text-charcoal-600">Already have an account? </span>
          <Link href="/login" className="font-semibold text-cobalt-600 hover:text-cobalt-700">
            Sign in
          </Link>
        </>
      }
    >
      <SignupForm />
    </AuthShell>
  );
}
