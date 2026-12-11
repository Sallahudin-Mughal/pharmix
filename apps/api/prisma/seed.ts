import { PrismaClient } from "@prisma/client";

import { hashPassword } from "../src/common/crypto/password";

/**
 * Development seed: one demo pharmacy with an owner, a manager and a cashier.
 *
 * Idempotent — re-running updates the demo records instead of duplicating them,
 * so `pnpm db:seed` is safe at any time.
 */
const DEMO_TENANT = {
  slug: "al-shifa",
  name: "Al-Shifa Pharmacy",
};

const DEMO_USERS = [
  { email: "owner@alshifa.test", fullName: "Ayesha Khan", role: "OWNER" as const },
  { email: "manager@alshifa.test", fullName: "Bilal Ahmed", role: "MANAGER" as const },
  { email: "cashier@alshifa.test", fullName: "Hamza Iqbal", role: "CASHIER" as const },
];

const DEMO_PASSWORD = "Pharmix#2026";

async function main() {
  const prisma = new PrismaClient();

  const tenant = await prisma.tenant.upsert({
    where: { slug: DEMO_TENANT.slug },
    create: {
      slug: DEMO_TENANT.slug,
      name: DEMO_TENANT.name,
      businessType: "RETAIL",
    },
    update: { name: DEMO_TENANT.name },
  });

  const passwordHash = hashPassword(DEMO_PASSWORD);

  for (const user of DEMO_USERS) {
    await prisma.user.upsert({
      where: { tenantId_email: { tenantId: tenant.id, email: user.email } },
      create: {
        tenantId: tenant.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: "ACTIVE",
        passwordHash,
      },
      update: { fullName: user.fullName, role: user.role, status: "ACTIVE" },
    });
  }

  await prisma.auditLog.create({
    data: {
      tenantId: tenant.id,
      action: "SEED_DEMO_DATA",
      entityType: "tenant",
      entityId: tenant.id,
      after: { slug: tenant.slug, users: DEMO_USERS.length },
    },
  });

  console.log(`Seeded tenant "${tenant.name}" (${tenant.id}) with ${DEMO_USERS.length} users.`);
  console.log(`Demo password for every user: ${DEMO_PASSWORD}`);

  await prisma.$disconnect();
}

main().catch(async (error) => {
  console.error(error);
  process.exitCode = 1;
});
