import { PermissionGate } from "@/features/app/guard";
import { Purchasing } from "@/features/purchasing/purchasing";
export const metadata = { title: "Stocks" };
export default function StocksPage() {
  return (
    <PermissionGate permission="purchase.manage">
      <Purchasing initialTab="Goods receipts" onlyTab />
    </PermissionGate>
  );
}
