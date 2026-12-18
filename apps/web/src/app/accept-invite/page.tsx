import type { Metadata } from "next";

import { AcceptInviteForm } from "@/features/auth/accept-invite-form";
import { AuthShell } from "@/features/auth/auth-shell";

export const metadata: Metadata = {
  title: "Accept your invitation",
  description: "Set a password and join your pharmacy workspace on Pharmix.",
};

export default function AcceptInvitePage() {
  return (
    <AuthShell eyebrow="Team invitation" title="Set up your account" lead="">
      <AcceptInviteForm />
    </AuthShell>
  );
}
