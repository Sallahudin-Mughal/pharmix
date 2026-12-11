import type { Metadata } from "next";

import { FoundationBoard } from "@/features/foundation/foundation-board";

export const metadata: Metadata = {
  title: "Foundation",
  description:
    "Phase 1 foundation for Pharmix: monorepo, API, database, money handling, storage and jobs.",
};

export default function HomePage() {
  return <FoundationBoard />;
}
