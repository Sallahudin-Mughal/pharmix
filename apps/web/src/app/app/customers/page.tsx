import { PermissionGate } from "@/features/app/guard";
import { Customers } from "@/features/customer/customers";

export const metadata = { title: "Customers" };

export default function CustomersPage() {
  return (
    <PermissionGate permission="customer.view">
      <Customers />
    </PermissionGate>
  );
}
