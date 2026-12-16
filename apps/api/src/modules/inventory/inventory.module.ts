import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Module,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { Prisma, type UserRole } from "@prisma/client";
import { z } from "zod";
import { RequirePermissions } from "../../common/auth/decorators";
import { PermissionsService } from "../../common/auth/permissions.service";
import { AuditService } from "../../common/audit/audit.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { id, parse } from "../catalog/schema";
import { today, daysLeft, pickFefo } from "./stock";

const units = z.number().int().min(0).max(2147483647);
const requestCount = z
  .object({
    batchId: id,
    expected: z.number().int(),
    counted: units,
    kind: z.enum(["DAMAGE", "LOSS", "COUNT"]),
    reason: z.string().trim().min(1).max(240),
  })
  .strict();
const scopeRoles: UserRole[] = ["OWNER", "MANAGER", "SUPER_ADMIN"];
type Tx = Prisma.TransactionClient;
type Batch = {
  id: string;
  medicineId: string;
  batchNo: string;
  expiry: Date;
  quantity: number;
  ledger: number;
  createdAt: Date;
};
@Controller("inventory/:branch")
class InventoryController {
  constructor(
    private readonly db: PrismaService,
    private readonly context: TenantContext,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}
  private scoped<T>(
    branch: string,
    work: (tx: Tx, scope: { tenantId: string; branchId: string }, userId: string) => Promise<T>,
  ) {
    const branchId = parse(id, branch);
    const { tenantId, userId, role } = this.context.require();
    return this.db.withTenant(tenantId, async (tx) => {
      const branch = await tx.branch.findFirst({
        where: {
          id: branchId,
          isActive: true,
          userAccess: scopeRoles.includes(role) ? undefined : { some: { userId } },
        },
        select: { id: true },
      });
      if (!branch) throw new ForbiddenException("Branch is unavailable");
      return work(tx, { tenantId, branchId }, userId);
    });
  }
  @Get()
  @RequirePermissions("stock.view")
  list(@Param("branch") branch: string) {
    const role = this.context.require().role;
    return this.scoped(branch, async (tx, scope) => {
      const date = today();
      const meds = await tx.medicine.findMany({
        orderBy: [{ brand: "asc" }, { id: "asc" }],
        select: {
          id: true,
          brand: true,
          generic: true,
          formula: true,
          strength: true,
          form: true,
          unit: true,
          barcode: true,
          reorderLevels: { where: scope, select: { level: true } },
        },
      });
      // Read stored quantities and the movement sums in one snapshot.
      const rows = await tx.$queryRaw<Batch[]>(Prisma.sql`
SELECT b.id,b.medicine_id AS "medicineId",b.batch_no AS "batchNo",b.expiry,b.quantity,b.created_at AS "createdAt",
coalesce(sum(CASE WHEN m.to_branch_id=b.branch_id THEN m.quantity WHEN m.from_branch_id=b.branch_id THEN -m.quantity ELSE 0 END),0)::int AS ledger
FROM stock_batches b LEFT JOIN stock_movements m ON m.batch_id=b.id AND m.tenant_id=b.tenant_id
WHERE b.branch_id=${scope.branchId}::uuid AND b.tenant_id=${scope.tenantId}::uuid
GROUP BY b.id ORDER BY b.expiry,b.created_at,b.id`);
      const byMedicine = new Map<string, Batch[]>();
      for (const row of rows) {
        const group = byMedicine.get(row.medicineId) ?? [];
        group.push(row);
        byMedicine.set(row.medicineId, group);
      }
      const medicines = meds.map(({ reorderLevels, ...m }) => {
        const batches = (byMedicine.get(m.id) ?? []).map((b) => ({
          ...b,
          days: daysLeft(b.expiry, date),
        }));
        const level = reorderLevels[0]?.level ?? 0;
        const available = batches.reduce(
          (sum, b) =>
            sum + (b.days > 0 && b.quantity > 0 && b.quantity === b.ledger ? b.quantity : 0),
          0,
        );
        return { ...m, batches, level, available, low: available <= level };
      });
      const orderBy = { createdAt: "desc" } as const;
      const adjustments = this.permissions.has(role, "stock.adjust")
        ? await tx.stockAdjustment.findMany({ where: scope, orderBy })
        : [];
      const exceptions = this.permissions.has(role, "stock.approve")
        ? await tx.stockException.findMany({ where: { ...scope, reviewedAt: null }, orderBy })
        : [];
      return { date, medicines, adjustments, exceptions };
    });
  }
  @Get("movements/:batch")
  @RequirePermissions("stock.view")
  history(@Param("branch") branch: string, @Param("batch") batch: string) {
    return this.scoped(branch, async (tx, scope) =>
      tx.stockMovement.findMany({
        where: { batchId: parse(id, batch), batch: scope },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      }),
    );
  }
  @Get("fefo")
  @RequirePermissions("stock.view")
  preview(@Param("branch") branch: string, @Query() input: unknown) {
    const { medicineId, quantity } = parse(
      z.object({ medicineId: id, quantity: z.coerce.number().int().positive().max(2147483647) }),
      input,
    );
    return this.scoped(branch, async (tx, scope) =>
      pickFefo(
        await tx.stockBatch.findMany({ where: { ...scope, medicineId, quantity: { gt: 0 } } }),
        quantity,
        today(),
      ),
    );
  }
  @Post("levels")
  @RequirePermissions("stock.adjust")
  level(@Param("branch") branch: string, @Body() body: unknown) {
    const { medicineId, level } = parse(z.object({ medicineId: id, level: units }), body);
    return this.scoped(branch, async (tx, scope, userId) => {
      if (!(await tx.medicine.findUnique({ where: { id: medicineId } })))
        throw new BadRequestException("Unknown medicine");
      const key = { ...scope, medicineId };
      const row = await tx.reorderLevel.upsert({
        where: { tenantId_branchId_medicineId: key },
        create: { ...key, level },
        update: { level },
      });
      await this.audit.record(tx, {
        tenantId: scope.tenantId,
        actorUserId: userId,
        action: "REORDER_LEVEL_SET",
        entityType: "reorder_level",
        entityId: row.id,
        after: { level },
      });
      return row;
    });
  }
  @Post("counts")
  @RequirePermissions("stock.adjust")
  count(@Param("branch") branch: string, @Body() body: unknown) {
    const data = parse(requestCount, body);
    return this.scoped(branch, async (tx, scope, userId) => {
      const batch = await tx.stockBatch.findFirst({ where: { ...scope, id: data.batchId } });
      if (!batch || batch.quantity !== data.expected)
        throw new ConflictException("Stock changed. Refresh before counting.");
      if (data.kind !== "COUNT" && data.counted >= data.expected)
        throw new BadRequestException("Damage or loss must reduce stock");
      if (data.counted - data.expected > 2147483647)
        throw new BadRequestException("Difference is too large");
      const row = await tx.stockAdjustment.create({
        data: { ...scope, ...data, requestedBy: userId },
      });
      await this.audit.record(tx, {
        tenantId: scope.tenantId,
        actorUserId: userId,
        action: "STOCK_COUNT_REQUESTED",
        entityType: "stock_adjustment",
        entityId: row.id,
        after: data,
      });
      return row;
    }).catch((e) => {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
        throw new ConflictException("A count is already pending for this batch");
      throw e;
    });
  }

  @Post("review")
  @RequirePermissions("stock.approve")
  review(@Param("branch") branch: string, @Body() body: unknown) {
    const decision = parse(z.object({ id, approve: z.boolean() }), body);
    return this.scoped(branch, async (tx, scope, userId) => {
      const where = { ...scope, id: decision.id, status: "PENDING" };
      const status = decision.approve ? "APPROVED" : "REJECTED";
      const changed = await tx.stockAdjustment.updateMany({
        where,
        data: { status, reviewedBy: userId, reviewedAt: new Date() },
      });
      if (!changed.count) throw new ConflictException("Request is no longer pending");
      const row = await tx.stockAdjustment.findUniqueOrThrow({ where: { id: decision.id } });
      let outcome = status;
      if (decision.approve) {
        const updated = await tx.stockBatch.updateMany({
          where: { ...scope, id: row.batchId, quantity: row.expected },
          data: { quantity: row.counted },
        });
        const delta = row.counted - row.expected;
        if (!updated.count) {
          outcome = "STALE";
          await tx.stockAdjustment.update({ where: { id: row.id }, data: { status: outcome } });
          await tx.stockException.create({
            data: {
              ...scope,
              batchId: row.batchId,
              kind: "STALE",
              detail: "Stock changed after the count. Recount before adjusting.",
            },
          });
        } else if (delta) {
          await tx.stockMovement.create({
            data: {
              tenantId: scope.tenantId,
              batchId: row.batchId,
              documentId: row.id,
              type: "ADJUST",
              quantity: Math.abs(delta),
              fromBranchId: delta < 0 ? scope.branchId : null,
              toBranchId: delta > 0 ? scope.branchId : null,
            },
          });
        }
      }
      await this.audit.record(tx, {
        tenantId: scope.tenantId,
        actorUserId: userId,
        action: "STOCK_COUNT_" + outcome,
        entityType: "stock_adjustment",
        entityId: row.id,
        after: { outcome },
      });
      return { status: outcome };
    });
  }
  @Post("acknowledge")
  @RequirePermissions("stock.approve")
  acknowledge(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(z.object({ id }), body);
    return this.scoped(branch, async (tx, scope, userId) => {
      const updated = await tx.stockException.updateMany({
        where: { ...scope, id: input.id, reviewedAt: null },
        data: { reviewedAt: new Date(), reviewedBy: userId },
      });
      if (!updated.count) throw new ConflictException("Exception already reviewed or unavailable");
      await this.audit.record(tx, {
        tenantId: scope.tenantId,
        actorUserId: userId,
        action: "STOCK_EXCEPTION_REVIEWED",
        entityType: "stock_exception",
        entityId: input.id,
      });
      return { id: input.id };
    });
  }
}
@Module({ controllers: [InventoryController] })
export class InventoryModule {}
