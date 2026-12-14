import { Suspense } from "react";
import { PermissionGate } from "@/features/app/guard";
import { Reports } from "@/features/app/reports";
export const metadata = { title: "Reports" };
export default function ReportsPage() {
  return (
    <PermissionGate permission="report.view">
      <Suspense fallback={<p>Loading reports…</p>}>
        <Reports />
      </Suspense>
    </PermissionGate>
  );
}
