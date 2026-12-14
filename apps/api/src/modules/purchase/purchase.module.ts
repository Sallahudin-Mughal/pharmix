import { BadRequestException, Body, Controller, Get, Module, Param, Post } from "@nestjs/common";
import { Prisma, type Grn } from "@prisma/client";
import { toPaisa, sumPaisa, roundHalfUpDivide, toJsonSafe } from "@pharmix/shared";
import { z } from "zod";
import { RequirePermissions } from "../../common/auth/decorators";
import { AuditService } from "../../common/audit/audit.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { DocumentModule } from "../document/document.module";
import { DocumentSequenceService } from "../document/document-sequence.service";
import { id, parse } from "../catalog/schema";
import { openingDue } from "../onboarding/opening";

const text = z.string().trim().max(150);
const amount = z
  .string()
  .regex(/^\d{1,8}(\.\d{1,2})?$/)
  .transform((v) => toPaisa(v));
const positive = amount.refine((v) => v > 0n, "Enter a positive amount");
const qty = z.number().int().min(1).max(100000);
const line = z
  .object({ medicineId: id, packs: qty, packSize: qty.max(10000), packCostPaisa: positive })
  .strict();
const received = line.extend({
  batchNo: text.min(1),
  expiry: z.string().date(),
  bonus: z.number().int().min(0).max(100000),
  mrpPaisa: amount,
  tpPaisa: amount,
});
const command = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("supplier"),
    id: id.optional(),
    name: text.min(1),
    contact: text,
    ntn: text,
    strn: text,
    termsDays: z.number().int().min(0).max(3650),
  }),
  z.object({ action: z.literal("archive"), supplierId: id }),
  z.object({ action: z.literal("order"), supplierId: id, lines: z.array(line).min(1).max(50) }),
  z.object({ action: z.literal("approve"), supplierId: id, orderId: id }),
  z.object({
    action: z.literal("receive"),
    supplierId: id,
    orderId: id.optional(),
    lines: z.array(received).min(1).max(50),
  }),
  z.object({
    action: z.literal("pay"),
    supplierId: id,
    grnId: id.optional(),
    method: z.enum(["Cash", "Bank", "Cheque"]),
    amountPaisa: positive,
    chequeDate: z.string().date().optional(),
    chequeEncashDate: z.string().date().optional(),
  }),
  z.object({ action: z.literal("clearCheque"), paymentId: id }),
  z.object({
    action: z.literal("return"),
    supplierId: id,
    batchId: id,
    quantity: z.number().int().positive().max(2000000000),
    reason: text.min(1),
  }),
]);
type Tx = Prisma.TransactionClient;
function check(value: unknown, message: string): asserts value {
  if (!value) throw new BadRequestException(message);
}
function due(g: Grn) {
  return g.totalPaisa - g.paidPaisa - g.returnedPaisa;
}
async function settle(tx: Tx, g: Grn, paid: bigint, returned: bigint) {
  const paidPaisa = g.paidPaisa + paid,
    returnedPaisa = g.returnedPaisa + returned;
  const status =
    paidPaisa + returnedPaisa >= g.totalPaisa ? "PAID" : paidPaisa ? "PARTIAL" : "UNPAID";
  await tx.grn.update({ where: { id: g.id }, data: { paidPaisa, returnedPaisa, status } });
}

@Controller("purchasing/:branch")
@RequirePermissions("purchase.manage")
class Purchasing {
  constructor(
    private readonly db: PrismaService,
    private readonly context: TenantContext,
    private readonly numbers: DocumentSequenceService,
    private readonly audit: AuditService,
  ) {}
  @Get()
  async list(@Param("branch") branch: string) {
    const branchId = parse(id, branch);
    const { tenantId } = this.context.require();
    const snapshot = await this.db.withTenant(
      tenantId,
      async (tx) => {
        check(
          await tx.branch.findFirst({ where: { id: branchId, isActive: true } }),
          "Invalid branch",
        );
        const where = { branchId };
        const orderBy = { createdAt: "desc" } as const;
        return {
          suppliers: await tx.supplier.findMany({
            where: { archived: false },
            orderBy: { name: "asc" },
          }),
          orders: await tx.purchaseOrder.findMany({
            where,
            orderBy,
            include: { purchaseOrderItemRows: true },
          }),
          receipts: await tx.grn.findMany({ where, orderBy }),
          batches: await tx.stockBatch.findMany({
            where: { ...where, item: { isNot: null } },
            orderBy,
            include: {
              item: true,
              medicine: { select: { brand: true, strength: true, unit: true } },
            },
          }),
          ledger: await tx.ledgerEntry.findMany({
            where: { ...where, partyType: "SUPPLIER" },
            orderBy,
          }),
          payments: await tx.payment.findMany({
            where: { ...where, partyType: "SUPPLIER" },
            include: { paymentAllocationRows: true },
            orderBy,
          }),
        };
      },
      { timeout: 15000 },
    );
    return toJsonSafe(snapshot);
  }
  @Post()
  write(@Param("branch") branch: string, @Body() body: unknown) {
    const c = parse(command, body),
      branchId = parse(id, branch);
    const auth = this.context.require(),
      { tenantId, userId } = auth;
    return this.db.withTenant(tenantId, async (tx) => {
      check(
        await tx.branch.findFirst({ where: { id: branchId, isActive: true } }),
        "Invalid branch",
      );
      const scope = { tenantId, branchId };
      async function done(entityId: string) {
        await thisAudit.record(tx, {
          tenantId,
          actorUserId: userId,
          action: "PURCHASE_" + c.action.toUpperCase(),
          entityType: "purchase",
          entityId,
          after: { branchId },
        });
        return { id: entityId };
      }
      const thisAudit = this.audit;
      if (c.action === "supplier") {
        const { name, contact, ntn, strn, termsDays } = c;
        const data = { name, contact, ntn, strn, termsDays };
        if (c.id) {
          check(
            (await tx.supplier.updateMany({ where: { id: c.id, archived: false }, data })).count,
            "Supplier unavailable",
          );
          return done(c.id);
        }
        return done(
          (await tx.supplier.create({ data: { tenantId, ...data, archived: false } })).id,
        );
      }
      if (c.action === "clearCheque") {
        const where = {
          ...scope,
          id: c.paymentId,
          partyType: "SUPPLIER",
          method: "Cheque",
          chequeEncashDate: { not: null },
        };
        const updated = await tx.payment.updateMany({
          where: { ...where, chequeClearedAt: null },
          data: { chequeClearedAt: new Date() },
        });
        if (updated.count) return done(c.paymentId);
        check(
          await tx.payment.findFirst({ where, select: { id: true } }),
          "Cheque payment unavailable",
        );
        return { id: c.paymentId };
      }
      const { supplierId } = c;
      // Serialize settlement, receipt and return decisions for this supplier.
      const locked = await tx.$queryRaw<{ id: string }[]>(
        Prisma.sql`SELECT id FROM suppliers WHERE id=${supplierId}::uuid AND NOT archived FOR UPDATE`,
      );
      check(locked.length, "Supplier unavailable");
      const where = { ...scope, supplierId };
      const party = { ...scope, partyType: "SUPPLIER", partyId: supplierId };
      if (c.action === "archive") {
        check(
          !(await tx.purchaseOrder.count({ where: { supplierId } })) &&
            !(await tx.grn.count({ where: { supplierId } })) &&
            !(await tx.ledgerEntry.count({
              where: { partyId: supplierId, partyType: "SUPPLIER" },
            })),
          "Suppliers with purchasing history must be retained",
        );
        await tx.supplier.update({ where: { id: supplierId }, data: { archived: true } });
        return done(supplierId);
      }
      if (c.action === "approve") {
        check(
          (
            await tx.purchaseOrder.updateMany({
              where: { ...where, id: c.orderId, status: "DRAFT" },
              data: { status: "APPROVED" },
            })
          ).count,
          "Select a draft order",
        );
        return done(c.orderId);
      }
      if (c.action === "pay") {
        const cheque = c.method === "Cheque";
        if (cheque) {
          check(c.chequeDate && c.chequeEncashDate, "Enter the cheque date and encashment date");
          check(
            c.chequeEncashDate >= c.chequeDate,
            "Encashment date cannot be before the cheque date",
          );
        }
        const opening = c.grnId ? null : await openingDue(tx, branchId, "SUPPLIER", supplierId);
        const invoices = await tx.grn.findMany({
          where: { ...where, id: c.grnId, status: { not: "PAID" } },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        });
        check(
          sumPaisa(invoices.map(due)) + (opening?.duePaisa ?? 0n) >= c.amountPaisa,
          "Payment exceeds the selected outstanding amount",
        );
        const payment = await tx.payment.create({
          data: {
            ...party,
            collectedBy: userId,
            method: c.method,
            amountPaisa: c.amountPaisa,
            chequeDate: cheque && c.chequeDate ? new Date(c.chequeDate) : undefined,
            chequeEncashDate:
              cheque && c.chequeEncashDate ? new Date(c.chequeEncashDate) : undefined,
          },
        });
        let left = c.amountPaisa;
        if (opening) {
          const amountPaisa = left < opening.duePaisa ? left : opening.duePaisa;
          await tx.paymentAllocation.create({
            data: { tenantId, paymentId: payment.id, documentId: opening.id, amountPaisa },
          });
          left -= amountPaisa;
        }
        for (const g of invoices) {
          if (!left) break;
          const amountPaisa = left < due(g) ? left : due(g);
          await settle(tx, g, amountPaisa, 0n);
          await tx.paymentAllocation.create({
            data: { tenantId, paymentId: payment.id, documentId: g.id, amountPaisa },
          });
          left -= amountPaisa;
        }
        await tx.ledgerEntry.create({
          data: {
            ...party,
            type: "PAYMENT",
            documentId: payment.id,
            debitPaisa: c.amountPaisa,
            creditPaisa: 0n,
          },
        });
        return done(payment.id);
      }
      if (c.action === "return") {
        const b = await tx.stockBatch.findFirst({
          where: { ...scope, id: c.batchId, item: { grn: { supplierId } } },
          include: { item: { include: { grn: true } } },
        });
        check(b && b.quantity >= c.quantity, "Insufficient batch stock");
        check(b.item, "Opening stock has no purchase receipt");
        const g = b.item.grn;
        const previous = await tx.purchaseReturn.aggregate({
          where: { batchId: b.id },
          _sum: { quantity: true },
        });
        const prior = previous._sum.quantity ?? 0;
        // Credit paid units first, never credit free units. Round cumulative cost once.
        const paidUnits = b.item.packs * b.packSize;
        function credit(units: number) {
          return roundHalfUpDivide(
            BigInt(Math.min(units, paidUnits)) * b!.packCostPaisa,
            BigInt(b!.packSize),
          );
        }
        const amountPaisa = credit(prior + c.quantity) - credit(prior);
        check(
          (
            await tx.stockBatch.updateMany({
              where: { id: b.id, quantity: { gte: c.quantity } },
              data: { quantity: { decrement: c.quantity } },
            })
          ).count,
          "Stock changed",
        );
        const r = await tx.purchaseReturn.create({
          data: {
            ...scope,
            grnId: g.id,
            batchId: b.id,
            quantity: c.quantity,
            amountPaisa,
            reason: c.reason,
          },
        });
        await tx.stockMovement.create({
          data: {
            tenantId,
            batchId: b.id,
            fromBranchId: branchId,
            type: "RETURN",
            quantity: c.quantity,
            documentId: r.id,
          },
        });
        await settle(tx, g, 0n, amountPaisa);
        await tx.ledgerEntry.create({
          data: {
            ...party,
            type: "RETURN",
            documentId: r.id,
            debitPaisa: amountPaisa,
            creditPaisa: 0n,
          },
        });
        return done(r.id);
      }

      const meds = await tx.medicine.findMany({
        where: { id: { in: c.lines.map((l) => l.medicineId) } },
      });
      const labels = new Map(meds.map((m) => [m.id, [m.brand, m.strength, m.form].join(" ")]));
      check(
        c.lines.every((l) => labels.has(l.medicineId)),
        "Invalid medicine",
      );
      const totalPaisa = sumPaisa(c.lines.map((l) => BigInt(l.packs) * l.packCostPaisa));
      check(totalPaisa <= BigInt(Number.MAX_SAFE_INTEGER), "Document total too large");
      const { number, fiscalYear } = await this.numbers.allocate(tx, tenantId, auth, {
        branchId,
        docType: c.action === "order" ? "PO" : "GRN",
      });
      if (c.action === "order") {
        const po = await tx.purchaseOrder.create({
          data: { ...where, number, fiscalYear, status: "DRAFT" },
        });
        await tx.purchaseOrderItem.createMany({
          data: c.lines.map((l) => ({
            ...l,
            tenantId,
            orderId: po.id,
            label: labels.get(l.medicineId)!,
          })),
        });
        return done(po.id);
      }
      if (c.orderId) {
        const po = await tx.purchaseOrder.findFirst({
          where: { ...where, id: c.orderId, status: "APPROVED" },
          include: { purchaseOrderItemRows: true },
        });
        check(po, "Select an approved order");
        const signature = (rows: z.infer<typeof line>[]) =>
          rows
            .map((l) => [l.medicineId, l.packSize, l.packs, l.packCostPaisa].join(":"))
            .sort()
            .join("|");
        check(
          signature(po.purchaseOrderItemRows) === signature(c.lines),
          "Receipt must match the approved order",
        );
        await tx.purchaseOrder.update({ where: { id: c.orderId }, data: { status: "RECEIVED" } });
      }
      const grn = await tx.grn.create({
        data: {
          ...where,
          number,
          fiscalYear,
          orderId: c.orderId,
          totalPaisa,
          paidPaisa: 0n,
          returnedPaisa: 0n,
          status: "UNPAID",
        },
      });
      for (const l of c.lines) {
        const { packs, bonus, expiry, ...details } = l;
        check(
          expiry > new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10),
          "Enter a future expiry date",
        );
        const info = { tenantId, ...details, expiry: new Date(expiry) };
        const item = await tx.grnItem.create({ data: { ...info, grnId: grn.id, packs, bonus } });
        const quantity = (packs + bonus) * l.packSize;
        const b = await tx.stockBatch.create({
          data: { ...info, branchId, itemId: item.id, quantity },
        });
        await tx.stockMovement.create({
          data: {
            tenantId,
            batchId: b.id,
            toBranchId: branchId,
            type: "PURCHASE",
            quantity,
            documentId: grn.id,
          },
        });
      }
      await tx.ledgerEntry.create({
        data: {
          ...party,
          type: "GRN",
          documentId: grn.id,
          creditPaisa: totalPaisa,
          debitPaisa: 0n,
        },
      });
      return done(grn.id);
    });
  }
}
@Module({ imports: [DocumentModule], controllers: [Purchasing] })
export class PurchaseModule {}
