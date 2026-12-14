import { PermissionGate } from "@/features/app/guard";
import { Inventory } from "@/features/app/inventory";

export const metadata = { title: "Inventory" };

export default function InventoryPage() {
  return (
    <PermissionGate permission="stock.view">
      <Inventory />
    </PermissionGate>
  );
}
