import type { Metadata } from "next";

import { Overview } from "@/features/app/overview";

export const metadata: Metadata = {
  title: "Overview",
  description: "Your pharmacy workspace on Pharmix.",
};

export default function WorkspacePage() {
  return <Overview />;
}
