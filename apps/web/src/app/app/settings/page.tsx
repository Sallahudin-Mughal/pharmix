import type { Metadata } from "next";

import { PermissionGate } from "@/features/app/guard";
import { Settings } from "@/features/app/settings";

export const metadata: Metadata = {
  title: "Settings",
  description: "Business type and module settings for your pharmacy.",
};

export default function SettingsPage() {
  return (
    <PermissionGate permission="settings.view">
      <Settings />
    </PermissionGate>
  );
}
