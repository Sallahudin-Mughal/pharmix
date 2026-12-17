import { PrismaClient } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { hashPassword } from "../src/common/crypto/password";
import { PERMISSIONS, ROLE_PERMISSIONS } from "../src/common/auth/permission-catalog";
import { defaultFeatureFlags, FEATURE_KEYS } from "../src/common/features/feature-catalog";

/**
 * Seed the permission catalogue in all environments. Development and test
 * environments also get a demo pharmacy.
 *
 * Idempotent — re-running updates the demo records instead of duplicating them,
 * so `pnpm db:seed` is safe at any time. Runs with the tenant context set,
 * because RLS is enabled before seeding (D10).
 */
const DEMO_TENANT = {
  slug: "al-shifa",
  name: "Al-Shifa Pharmacy",
};

const DEMO_BRANCHES = [
  {
    code: "MAIN",
    name: "Al-Shifa Main",
    address: "Gulberg III, Lahore",
    phone: "+92 42 111 000 111",
  },
  {
    code: "LHR2",
    name: "Al-Shifa DHA",
    address: "DHA Phase 5, Lahore",
    phone: "+92 42 111 000 112",
  },
];

const DEMO_USERS = [
  { email: "owner@alshifa.test", fullName: "Ayesha Khan", role: "OWNER" as const },
  { email: "manager@alshifa.test", fullName: "Bilal Ahmed", role: "MANAGER" as const },
  { email: "cashier@alshifa.test", fullName: "Hamza Iqbal", role: "CASHIER" as const },
];

const DEMO_PASSWORD = "Pharmix#2026";

async function main() {
  const prisma = new PrismaClient();

  // Global RBAC catalogue — no tenant context, no RLS on these tables.
  await prisma.permission.createMany({
    data: PERMISSIONS.map((permission) => ({ ...permission })),
    skipDuplicates: true,
  });

  await prisma.rolePermission.createMany({
    data: Object.entries(ROLE_PERMISSIONS).flatMap(([role, permissions]) =>
      permissions.map((permissionCode) => ({
        role: role as keyof typeof ROLE_PERMISSIONS,
        permissionCode,
      })),
    ),
    skipDuplicates: true,
  });

  if (process.env.NODE_ENV === "production") {
    await prisma.$disconnect();
    return;
  }

  const existing = await prisma.tenantDirectory.findUnique({
    where: { slug: DEMO_TENANT.slug },
  });
  const tenantId = existing?.tenantId ?? randomUUID();

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;

      const tenant = await tx.tenant.upsert({
        where: { id: tenantId },
        create: {
          id: tenantId,
          slug: DEMO_TENANT.slug,
          name: DEMO_TENANT.name,
          businessType: "RETAIL",
        },
        update: { name: DEMO_TENANT.name },
      });

      await tx.tenantDirectory.upsert({
        where: { tenantId },
        create: { tenantId, slug: DEMO_TENANT.slug },
        update: { slug: DEMO_TENANT.slug },
      });

      const branches = [];
      for (const branch of DEMO_BRANCHES) {
        branches.push(
          await tx.branch.upsert({
            where: { tenantId_code: { tenantId: tenant.id, code: branch.code } },
            create: { tenantId: tenant.id, ...branch },
            update: {
              name: branch.name,
              address: branch.address,
              phone: branch.phone,
              isActive: true,
            },
            select: { id: true, code: true },
          }),
        );
      }

      const defaults = defaultFeatureFlags(tenant.businessType);
      for (const key of FEATURE_KEYS) {
        await tx.featureFlag.upsert({
          where: { tenantId_key: { tenantId: tenant.id, key } },
          create: { tenantId: tenant.id, key, enabled: defaults[key], source: "BUSINESS_TYPE" },
          update: { enabled: defaults[key] },
        });
      }

      const passwordHash = hashPassword(DEMO_PASSWORD);

      for (const member of DEMO_USERS) {
        const user = await tx.user.upsert({
          where: { tenantId_email: { tenantId: tenant.id, email: member.email } },
          create: {
            tenantId: tenant.id,
            email: member.email,
            fullName: member.fullName,
            role: member.role,
            status: "ACTIVE",
            passwordHash,
          },
          update: {
            fullName: member.fullName,
            role: member.role,
            status: "ACTIVE",
            passwordHash,
          },
          select: { id: true },
        });

        // Owner and manager see every branch through their role; the cashier is
        // explicitly granted both demo branches so the switcher can be tried.
        for (const branch of branches) {
          await tx.userBranchAccess.upsert({
            where: { userId_branchId: { userId: user.id, branchId: branch.id } },
            create: { tenantId: tenant.id, userId: user.id, branchId: branch.id },
            update: {},
          });
        }
      }

      await tx.auditLog.create({
        data: {
          tenantId: tenant.id,
          action: "SEED_DEMO_DATA",
          entityType: "tenant",
          entityId: tenant.id,
          after: {
            slug: tenant.slug,
            users: DEMO_USERS.length,
            branches: DEMO_BRANCHES.length,
          },
        },
      });

      console.log(`Seeded tenant "${tenant.name}" (${tenant.id}) with ${DEMO_USERS.length} users.`);
      console.log(`Demo password for every user: ${DEMO_PASSWORD}`);
    },
    { timeout: 60_000 },
  );

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  process.exitCode = 1;
});
