import type { Prisma } from "@prisma/client";
import { ForbiddenException } from "@nestjs/common";

export async function assertActive(db: Prisma.TransactionClient, tenantId: string) {
  const rows = await db.$queryRaw<
    { tenant_id: string }[]
  >`SELECT tenant_id FROM platform_suspensions WHERE tenant_id=${tenantId}::uuid`;
  if (rows.length)
    throw new ForbiddenException("This pharmacy is suspended. Contact platform support.");
}
