import type { Metadata } from "next";
import { AccountAccess } from "@/features/auth/account-access";
import { SignupForm } from "@/features/auth/signup-form";

export const metadata: Metadata = {
  title: "Create a pharmacy",
  description: "Set up your pharmacy and owner account on Pharmix.",
};

export default function SignupPage() {
  return (
    <AccountAccess mode="signup">
      <SignupForm />
    </AccountAccess>
  );
}
