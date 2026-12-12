import { Documents } from "@/features/app/documents";
import { PermissionGate } from "@/features/app/guard";

export default function DocumentsPage() {
  return (
    <PermissionGate permission="document.sequence.view">
      <Documents />
    </PermissionGate>
  );
}
