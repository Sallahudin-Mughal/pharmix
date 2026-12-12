import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";

export interface AuditEntry {
  tenantId: string;
  actorUserId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: Prisma.InputJsonValue | null;
  after?: Prisma.InputJsonValue | null;
  ip?: string | null;
}

/**
 * Golden rule 5: important actions leave an audit row.
 *
 * Always called inside the same transaction as the change it describes, so the
 * audit entry cannot exist without the change (or vice versa).
 */
@Injectable()
export class AuditService {
  async record(tx: Prisma.TransactionClient, entry: AuditEntry): Promise<void> {
    await tx.auditLog.create({
      data: {
        tenantId: entry.tenantId,
        actorUserId: entry.actorUserId ?? null,
        action: entry.action,
        entityType: entry.entityType,
        entityId: entry.entityId ?? null,
        ip: entry.ip ?? null,
        ...(entry.before !== undefined && entry.before !== null ? { before: entry.before } : {}),
        ...(entry.after !== undefined && entry.after !== null ? { after: entry.after } : {}),
      },
    });
  }
}
