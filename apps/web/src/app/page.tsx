import type { Metadata } from "next";

import { HomeBoard } from "@/features/home/home-board";

export const metadata: Metadata = {
  title: "Pharmacy software",
  description:
    "Track stock, check batches and ring up sales across your pharmacy branches in Pakistan.",
};

export default function HomePage() {
  return <HomeBoard />;
}
