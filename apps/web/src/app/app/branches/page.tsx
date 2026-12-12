import { Branches } from "@/features/app/branches";
import { PermissionGate } from "@/features/app/guard";

export default function BranchesPage() {
  return (
    <PermissionGate permission="branch.view">
      <Branches />
    </PermissionGate>
  );
}
