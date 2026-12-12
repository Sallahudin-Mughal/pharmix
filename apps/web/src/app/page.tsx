import type { Metadata } from "next";

import { HomeBoard } from "@/features/home/home-board";

export const metadata: Metadata = {
  title: "Pharmacy software",
  description:
    "Pharmix: retail and wholesale pharmacy management with one calm workspace per pharmacy and a hard row-level tenant boundary.",
};

export default function HomePage() {
  return <HomeBoard />;
}
