"use client";

import { usePathname } from "next/navigation";
import { WorkspaceSkeleton } from "@/features/app/workspace-skeleton";

export default function Loading() {
  return <WorkspaceSkeleton pathname={usePathname()} />;
}
