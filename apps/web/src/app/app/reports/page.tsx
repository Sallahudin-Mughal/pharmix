import { Suspense } from "react";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { PermissionGate } from "@/features/app/guard";
import { Reports } from "@/features/app/reports";
export const metadata = { title: "Reports" };
export default function ReportsPage() {
  return (
    <PermissionGate permission="report.view">
      <Suspense fallback={<LoadingSkeleton label="Loading reports" toolbar columns={6} />}>
        <Reports />
      </Suspense>
    </PermissionGate>
  );
}
