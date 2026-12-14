import type { Metadata } from "next";

import { Dashboard } from "@/features/app/dashboard";

export const metadata: Metadata = {
  title: "Dashboard",
  description: "Your pharmacy workspace on Pharmix.",
};

export default function WorkspacePage() {
  return <Dashboard />;
}
