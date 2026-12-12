import { UserRole } from "@prisma/client";

/**
 * Permission catalogue (Phase 3).
 *
 * Permission codes are the stable contract between the API guards and the web
 * navigation. They are stored in `permissions` / `role_permissions` so the
 * matrix can be audited and, later, customised per plan without code changes.
 *
 * Keep this list and `prisma/rls` / seed data in sync.
 */
export interface PermissionDefinition {
  code: string;
  module: string;
  description: string;
}

export const PERMISSIONS: PermissionDefinition[] = [
  { code: "branch.view", module: "branches", description: "See branches and the branch switcher" },
  {
    code: "branch.manage",
    module: "branches",
    description: "Create, edit and deactivate branches",
  },
  { code: "member.view", module: "team", description: "See staff accounts" },
  { code: "member.invite", module: "team", description: "Invite new staff members" },
  { code: "member.manage", module: "team", description: "Change roles and branch access" },
  { code: "settings.view", module: "settings", description: "See business settings" },
  { code: "settings.manage", module: "settings", description: "Change business settings" },
  {
    code: "document.sequence.view",
    module: "documents",
    description: "See document numbering sequences",
  },
  {
    code: "document.sequence.manage",
    module: "documents",
    description: "Allocate and configure document numbers",
  },
  { code: "sale.create", module: "sales", description: "Create a sale" },
  {
    code: "sale.discount.above_10",
    module: "sales",
    description: "Give a discount larger than 10%",
  },
  { code: "stock.view", module: "inventory", description: "See stock levels" },
  { code: "stock.adjust", module: "inventory", description: "Adjust stock" },
  { code: "report.view", module: "reports", description: "See reports and dashboard totals" },
];

const ALL = PERMISSIONS.map((permission) => permission.code);

/**
 * Default role matrix. `SUPER_ADMIN` is a platform role (Phase 11) and never
 * belongs to a tenant user; it is kept here so the enum stays complete.
 */
export const ROLE_PERMISSIONS: Record<UserRole, string[]> = {
  OWNER: ALL,
  MANAGER: ALL,
  PHARMACIST: [
    "branch.view",
    "member.view",
    "settings.view",
    "document.sequence.view",
    "sale.create",
    "sale.discount.above_10",
    "stock.view",
    "stock.adjust",
    "report.view",
  ],
  CASHIER: ["branch.view", "sale.create", "stock.view"],
  SALESMAN: ["branch.view", "sale.create", "stock.view"],
  DELIVERY: ["branch.view", "stock.view"],
  SUPER_ADMIN: ALL,
};
