import { PermissionGate } from "@/features/app/guard";
import { Pos } from "@/features/app/pos";
export const metadata = { title: "Retail POS" };
export default function PosPage() {
  return (
    <PermissionGate permission="sale.create">
      <Pos />
    </PermissionGate>
  );
}
