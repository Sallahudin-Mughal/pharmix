import { PermissionGate } from "@/features/app/guard";
import { Pricing } from "@/features/customer/pricing";

export const metadata = { title: "Pricing & schemes" };

export default function PricingPage() {
  return (
    <PermissionGate permission="pricing.manage">
      <Pricing />
    </PermissionGate>
  );
}
