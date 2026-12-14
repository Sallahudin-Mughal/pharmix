import { PermissionGate } from "@/features/app/guard";
import { Purchasing } from "@/features/purchasing/purchasing";
export const metadata = { title: "Purchasing" };
export default function PurchasingPage() {
  return (
    <PermissionGate permission="purchase.manage">
      <Purchasing />
    </PermissionGate>
  );
}
