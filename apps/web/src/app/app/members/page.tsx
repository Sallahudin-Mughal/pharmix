import type { Metadata } from "next";

import { PermissionGate } from "@/features/app/guard";
import { Members } from "@/features/app/members";

export const metadata: Metadata = {
  title: "Staff",
  description: "Staff accounts and branch access inside your pharmacy workspace.",
};

export default function MembersPage() {
  return (
    <PermissionGate permission="member.view">
      <Members />
    </PermissionGate>
  );
}
