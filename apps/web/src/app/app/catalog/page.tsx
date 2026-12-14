import { PermissionGate } from "@/features/app/guard";
import { Catalog } from "@/features/catalog/catalog";
export default function CatalogPage() {
  return (
    <PermissionGate permission="catalog.view">
      <Catalog />
    </PermissionGate>
  );
}
