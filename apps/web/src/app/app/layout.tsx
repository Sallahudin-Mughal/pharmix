import type { ReactNode } from "react";

import { AppShell } from "@/features/app/app-shell";
import { SessionProvider } from "@/features/app/session";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <SessionProvider>
      <AppShell>{children}</AppShell>
    </SessionProvider>
  );
}
