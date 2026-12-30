import { UserRole } from "@prisma/client";

import { PERMISSIONS } from "../auth/permission-catalog";
import { PermissionsService } from "../auth/permissions.service";

const ROLE_LABEL: Record<UserRole, string> = {
  OWNER: "Owner",
  MANAGER: "Manager",
  PHARMACIST: "Pharmacist",
  CASHIER: "Cashier",
  SALESMAN: "Salesman",
  DELIVERY: "Delivery",
  SUPER_ADMIN: "Super admin",
};

/**
 * Phase 3 exposes the role → permission matrix read-only. The web uses it to
 * explain what each role can do; guards never trust the client copy.
 */

export class RolesController {
  constructor(private readonly permissions: PermissionsService) {}

  async list() {
    // SUPER_ADMIN is a platform role and is not assignable inside a tenant.
    const roles = Object.values(UserRole)
      .filter((role) => role !== UserRole.SUPER_ADMIN)
      .map((role) => ({
        role,
        label: ROLE_LABEL[role],
        permissions: this.permissions.forRole(role),
      }));

    return { roles, permissions: PERMISSIONS };
  }
}
