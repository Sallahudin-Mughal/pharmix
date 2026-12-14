import { UserRole } from "@prisma/client";
import { describe, expect, it } from "vitest";

import { PERMISSIONS, ROLE_PERMISSIONS } from "./permission-catalog";

const CODES = new Set(PERMISSIONS.map((permission) => permission.code));

describe("permission catalogue", () => {
  it("has unique codes", () => {
    expect(CODES.size).toBe(PERMISSIONS.length);
  });

  it("only grants permissions that exist in the catalogue", () => {
    for (const [role, permissions] of Object.entries(ROLE_PERMISSIONS)) {
      for (const permission of permissions) {
        expect(CODES.has(permission), `${role} grants unknown permission ${permission}`).toBe(true);
      }
    }
  });

  it("lets an owner do everything", () => {
    expect(new Set(ROLE_PERMISSIONS.OWNER)).toEqual(CODES);
  });

  it("keeps a cashier to the counter", () => {
    expect(ROLE_PERMISSIONS.CASHIER).toEqual([
      "branch.view",
      "sale.create",
      "customer.view",
      "stock.view",
    ]);
    expect(ROLE_PERMISSIONS.CASHIER).not.toContain("member.invite");
    expect(ROLE_PERMISSIONS.CASHIER).not.toContain("settings.manage");
    expect(ROLE_PERMISSIONS.CASHIER).not.toContain("document.sequence.manage");
  });

  it("defines a matrix for every role in the enum", () => {
    for (const role of Object.values(UserRole)) {
      expect(ROLE_PERMISSIONS[role], `missing matrix for ${role}`).toBeDefined();
    }
  });
});
