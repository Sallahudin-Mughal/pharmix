import { PermissionGate } from "@/features/app/guard";
import { Wholesale } from "@/features/app/wholesale";

export const metadata = { title: "Wholesale invoicing" };

export default function WholesalePage() {
  return (
    <PermissionGate permission="sale.create">
      <Wholesale />
    </PermissionGate>
  );
}
