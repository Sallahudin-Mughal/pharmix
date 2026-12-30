import { Suspense } from "react";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { PermissionGate } from "@/features/app/guard";
import { RoutedPurchasing } from "@/features/purchasing/purchasing";
export const metadata = { title: "Purchasing" };
export default function PurchasingPage() {
  return (
    <PermissionGate permission="purchase.manage">
      <Suspense fallback={<LoadingSkeleton label="Loading purchasing" columns={6} />}>
        <RoutedPurchasing />
      </Suspense>
    </PermissionGate>
  );
}
