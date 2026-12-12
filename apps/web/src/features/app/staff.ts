import type { UserRole } from "@/lib/api";

export const ROLE_LABEL: Record<UserRole, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  PHARMACIST: "Pharmacist",
  CASHIER: "Cashier",
  SALESMAN: "Salesman",
  DELIVERY: "Delivery",
  SUPER_ADMIN: "Super admin",
};

export function initials(name: string): string {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}
