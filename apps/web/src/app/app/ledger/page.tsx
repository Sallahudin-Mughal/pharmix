import { PermissionGate } from "@/features/app/guard";
import { Purchasing } from "@/features/purchasing/purchasing";
export const metadata = { title: "Ledger" };
export default function LedgerPage() {
  return (
    <PermissionGate permission="purchase.manage">
      <Purchasing initialTab="Ledger" onlyTab />
    </PermissionGate>
  );
}
