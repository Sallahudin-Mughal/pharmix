import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Module,
  Param,
  Post,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma, type Grn } from "@prisma/client";
import {
  toPaisa,
  sumPaisa,
  roundHalfUpDivide,
  toJsonSafe,
  wholesaleBoxFactor,
} from "@pharmix/shared";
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
  .trim()
  .regex(
    /^(?:\d{1,8}|\d{1,3}(?:,\d{3}){1,2})(?:\.\d{1,2})?$/,
    "Enter an amount like 2750 or 2,750.00",
  )
  .transform((v) => v.replaceAll(",", ""))
  .refine((v) => v.split(".")[0]!.length <= 8, "Use up to 8 digits before the decimal point")
  .transform((v) => toPaisa(v));
const positive = amount.refine((v) => v > 0n, "Enter a positive amount");
const qty = z.number().int().min(1).max(100000);
const line = z
  .object({
    medicineId: id,
    packs: qty,
    packSize: z.number().int().min(1).max(2147483647),
    packCostPaisa: positive,
    stockUnit: z.enum(["Box", "Carton"]).optional(),
  })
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
  z.object({ action: z.literal("correctStock"), supplierId: id, batchId: id, line: received }),
  z.object({ action: z.literal("removeBatch"), supplierId: id, batchId: id }),
  z.object({ action: z.literal("voidReceipt"), supplierId: id, grnId: id }),
  z.object({
    action: z.literal("return"),
    supplierId: id,
    batchId: id,
    quantity: z.number().int().positive().max(2000000000),
    stockUnit: z.literal("Box").optional(),
    reason: text.min(1),
  }),
]);
type Tx = Prisma.TransactionClient;
type Scope = { tenantId: string; branchId: string };
type StockCorrection = Extract<
  z.infer<typeof command>,
  { action: "correctStock" | "removeBatch" | "voidReceipt" }
>;
function check(value: unknown, message: string): asserts value {
  if (!value) throw new BadRequestException(message);
}
function due(g: Grn) {
  return g.status === "VOID" ? 0n : g.totalPaisa - g.paidPaisa - g.returnedPaisa;
}
function normalizePack<T extends z.infer<typeof line>>(
  entry: T,
  medicine: { brand: string; unit: string; units: { name: string; factor: number }[] },
  wholesale: boolean,
  fromOrder = false,
) {
  const { stockUnit, ...data } = entry;
  if (!wholesale) {
    check(!stockUnit && data.packSize <= 10000, "Invalid pack size");
    return data;
  }
  const boxFactor = wholesaleBoxFactor(medicine.unit, medicine.units);
  check(boxFactor, `Set up a Box conversion for ${medicine.brand}`);
  if (stockUnit === "Box") return { ...data, packSize: boxFactor };
  if (stockUnit === "Carton") {
    const packSize = data.packSize * boxFactor;
    check(data.packSize > 1 && packSize <= 2147483647, "Enter a valid number of boxes per carton");
    return { ...data, packSize };
  }
  check(fromOrder && data.packSize % boxFactor === 0, "Select Box or Carton for wholesale stock");
  return data;
}
function receiptExpiry(expiry: string) {
  check(
    expiry > new Date(Date.now() + 5 * 3600000).toISOString().slice(0, 10),
    "Enter a future expiry date",
  );
  return new Date(expiry);
}
const purchaseCorrection = "PURCHASE_CORRECTION";
const isStockCorrection = (input: z.infer<typeof command>): input is StockCorrection =>
  input.action === "correctStock" ||
  input.action === "removeBatch" ||
  input.action === "voidReceipt";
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
    const db = this.db.db;
    check(await db.branch.findFirst({ where: { id: branchId, isActive: true } }), "Invalid branch");
    const where = { branchId };
    const orderBy = { createdAt: "desc" } as const;
    const [suppliers, orders, receipts, batches, ledger, payments] = await Promise.all([
      db.supplier.findMany({ where: { archived: false }, orderBy: { name: "asc" } }),
      db.purchaseOrder.findMany({
        where,
        orderBy,
        include: {
          purchaseOrderItemRows: { include: { medicine: { select: { unit: true, units: true } } } },
        },
      }),
      db.grn.findMany({ where, orderBy, include: { supplier: { select: { name: true } } } }),
      db.stockBatch.findMany({
        where: { ...where, item: { isNot: null } },
        orderBy,
        include: {
          item: true,
          medicine: {
            select: {
              brand: true,
              strength: true,
              unit: true,
              manufacturer: { select: { id: true, name: true } },
              units: { select: { name: true, factor: true } },
            },
          },
        },
      }),
      db.ledgerEntry.findMany({ where: { ...where, partyType: "SUPPLIER" }, orderBy }),
      db.payment.findMany({
        where: { ...where, partyType: "SUPPLIER" },
        include: { paymentAllocationRows: true },
        orderBy,
      }),
    ]);
    return toJsonSafe({ suppliers, orders, receipts, batches, ledger, payments });
  }
  @Post()
  write(@Param("branch") branch: string, @Body() body: unknown) {
    const c = parse(command, body),
      branchId = parse(id, branch);
    const auth = this.context.require(),
      { tenantId, userId } = auth;
    const receivesStock = c.action === "receive";
    const correction = isStockCorrection(c);
    const execute = async (tx: Tx) => {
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
          where: { ...where, id: c.grnId, status: { notIn: ["PAID", "VOID"] } },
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
      if (c.action === "removeBatch" || c.action === "voidReceipt") {
        return this.correctReceipt(tx, scope, userId, c, false);
      }
      const { businessType } = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { businessType: true },
      });
      const wholesale = businessType === "WHOLESALE";
      if (c.action === "correctStock") {
        return this.correctReceipt(tx, scope, userId, c, wholesale);
      }
      if (c.action === "return") {
        const b = await tx.stockBatch.findFirst({
          where: { ...scope, id: c.batchId, item: { grn: { supplierId } } },
          include: { item: { include: { grn: true } }, medicine: { include: { units: true } } },
        });
        check(b, "Batch unavailable");
        const factor = wholesale ? wholesaleBoxFactor(b.medicine.unit, b.medicine.units) : 1;
        check(!wholesale || c.stockUnit === "Box", "Return whole boxes in wholesale purchasing");
        check(factor, "Set up a Box conversion for this medicine");
        const quantity = c.quantity * factor;
        check(Number.isSafeInteger(quantity) && quantity <= b.quantity, "Insufficient batch stock");
        check(b.item, "Opening stock has no purchase receipt");
        const g = b.item.grn;
        check(g.status !== "VOID", "This receipt was voided");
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
        const amountPaisa = credit(prior + quantity) - credit(prior);
        check(
          (
            await tx.stockBatch.updateMany({
              where: { id: b.id, quantity: { gte: quantity } },
              data: { quantity: { decrement: quantity } },
            })
          ).count,
          "Stock changed",
        );
        const r = await tx.purchaseReturn.create({
          data: {
            ...scope,
            grnId: g.id,
            batchId: b.id,
            quantity,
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
            quantity,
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
        include: { units: { select: { name: true, factor: true } } },
      });
      const labels = new Map(meds.map((m) => [m.id, [m.brand, m.strength, m.form].join(" ")]));
      check(
        c.lines.every((l) => labels.has(l.medicineId)),
        "Invalid medicine",
      );
      const medicines = new Map(meds.map((m) => [m.id, m]));
      const fromOrder = c.action === "receive" && Boolean(c.orderId);
      const normalize = <T extends z.infer<typeof line>>(entry: T) =>
        normalizePack(entry, medicines.get(entry.medicineId)!, wholesale, fromOrder);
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
          data: c.lines.map(normalize).map((l) => ({
            ...l,
            tenantId,
            orderId: po.id,
            label: labels.get(l.medicineId)!,
          })),
        });
        return done(po.id);
      }
      const receivedLines = c.lines.map(normalize);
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
          signature(po.purchaseOrderItemRows) === signature(receivedLines),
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
      const stock = receivedLines.map(({ packs, bonus, expiry, ...details }) => {
        const info = { tenantId, ...details, expiry: receiptExpiry(expiry) };
        const quantity = (packs + bonus) * details.packSize;
        check(quantity <= 2147483647, "Stock quantity is too large");
        const itemId = randomUUID();
        const batchId = randomUUID();
        return {
          item: { ...info, id: itemId, grnId: grn.id, packs, bonus },
          batch: { ...info, id: batchId, branchId, itemId, quantity },
          movement: {
            tenantId,
            batchId,
            toBranchId: branchId,
            type: "PURCHASE",
            quantity,
            documentId: grn.id,
          },
        };
      });
      await tx.grnItem.createMany({ data: stock.map(({ item }) => item) });
      await tx.stockBatch.createMany({ data: stock.map(({ batch }) => batch) });
      await tx.stockMovement.createMany({ data: stock.map(({ movement }) => movement) });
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
    };
    return this.db
      .withTenant(tenantId, execute, receivesStock || correction ? { timeout: 25000 } : undefined)
      .catch((error: unknown) => {
        if (
          (receivesStock || correction) &&
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2028", "P2034"].includes(error.code)
        ) {
          throw new ServiceUnavailableException(
            receivesStock
              ? "Stock receiving could not finish. Refresh Goods receipts before trying again."
              : "The stock correction could not finish. Refresh the receipts and try again.",
          );
        }
        throw error;
      });
  }

  private async correctReceipt(
    tx: Tx,
    scope: Scope,
    userId: string,
    command: StockCorrection,
    wholesale: boolean,
  ) {
    const edit = command.action === "correctStock";
    const remove = command.action === "removeBatch";
    const single = command.action !== "voidReceipt";
    const receipt = await tx.grn.findFirst({
      where: {
        ...scope,
        supplierId: command.supplierId,
        ...(single
          ? { grnItemRows: { some: { stockBatchRows: { some: { id: command.batchId } } } } }
          : { id: command.grnId }),
      },
      include: { _count: { select: { purchaseReturnRows: true } } },
    });
    check(
      receipt && receipt.status === "UNPAID",
      "Only an unpaid, active goods receipt can be changed",
    );
    check(
      !single || !receipt.orderId,
      "This receipt is linked to a purchase order. Void it to reopen the order.",
    );
    check(
      !(await tx.paymentAllocation.count({ where: { documentId: receipt.id } })),
      "This receipt has a payment",
    );
    check(!receipt._count.purchaseReturnRows, "This receipt already has a purchase return");
    // Take the same batch locks as stock allocation before reading quantities or movements.
    const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
      SELECT b.id FROM stock_batches b JOIN grn_items i ON i.id=b.item_id
      WHERE b.tenant_id=${scope.tenantId}::uuid AND b.branch_id=${scope.branchId}::uuid
        AND i.grn_id=${receipt.id}::uuid ${single ? Prisma.sql`AND b.id=${command.batchId}::uuid` : Prisma.empty}
      ORDER BY b.id FOR UPDATE OF b`);
    check(locked.length, "Stock batch unavailable");
    const batches = await tx.stockBatch.findMany({
      where: { id: { in: locked.map(({ id }) => id) } },
      include: {
        item: true,
        _count: {
          select: {
            adjustments: true,
            stockMovementRows: {
              where: { NOT: { documentId: receipt.id, type: { in: ["PURCHASE", "ADJUST"] } } },
            },
          },
        },
      },
    });
    const type = single
      ? remove
        ? "PURCHASE_BATCH_REMOVED"
        : purchaseCorrection
      : "PURCHASE_VOID";
    const before = batches.map(({ item, quantity, id }) => ({ id, quantity, item }));
    let total = receipt.totalPaisa;
    const movements: Prisma.StockMovementCreateManyInput[] = [];
    for (const batch of batches) {
      const item = batch.item;
      check(
        item &&
          batch.quantity === (item.packs + item.bonus) * item.packSize &&
          !batch._count.adjustments &&
          !batch._count.stockMovementRows,
        "This batch already has stock activity. Use a return or inventory adjustment to correct it.",
      );
      check(!single || item.packs > 0, "This batch has already been removed");
      let quantity = 0;
      if (edit) {
        check(
          command.line.medicineId === batch.medicineId,
          "The medicine on an existing batch cannot be changed",
        );
        const medicine = await tx.medicine.findUniqueOrThrow({
          where: { id: batch.medicineId },
          select: { brand: true, unit: true, units: { select: { name: true, factor: true } } },
        });
        const { packs, bonus, expiry, medicineId, ...pack } = normalizePack(
          command.line,
          medicine,
          wholesale,
        );
        quantity = (packs + bonus) * pack.packSize;
        check(quantity <= 2147483647, "Stock quantity is too large");
        const details = {
          ...pack,
          medicineId,
          expiry:
            expiry === item.expiry.toISOString().slice(0, 10) ? item.expiry : receiptExpiry(expiry),
        };
        total += BigInt(packs) * pack.packCostPaisa - BigInt(item.packs) * item.packCostPaisa;
        check(total <= BigInt(Number.MAX_SAFE_INTEGER), "Document total too large");
        await tx.grnItem.update({ where: { id: item.id }, data: { ...details, packs, bonus } });
        await tx.stockBatch.update({ where: { id: batch.id }, data: { ...details, quantity } });
      } else {
        if (remove) {
          total -= BigInt(item.packs) * item.packCostPaisa;
          await tx.grnItem.update({ where: { id: item.id }, data: { packs: 0, bonus: 0 } });
        }
      }
      const delta = quantity - batch.quantity;
      if (delta)
        movements.push({
          tenantId: scope.tenantId,
          batchId: batch.id,
          type: "ADJUST",
          quantity: Math.abs(delta),
          documentId: receipt.id,
          ...(delta > 0 ? { toBranchId: scope.branchId } : { fromBranchId: scope.branchId }),
        });
    }
    if (!edit)
      await tx.stockBatch.updateMany({
        where: { ...scope, id: { in: batches.map(({ id }) => id) } },
        data: { quantity: 0 },
      });
    if (movements.length) await tx.stockMovement.createMany({ data: movements });
    const voided = !single || total === 0n;
    await tx.grn.update({
      where: { id: receipt.id },
      data: voided ? { status: "VOID" } : { totalPaisa: total },
    });
    if (voided && receipt.orderId) {
      await tx.purchaseOrder.update({
        where: { id: receipt.orderId },
        data: { status: "APPROVED" },
      });
    }
    const difference = (voided ? 0n : total) - receipt.totalPaisa;
    if (difference)
      await tx.ledgerEntry.create({
        data: {
          ...scope,
          partyType: "SUPPLIER",
          partyId: receipt.supplierId,
          type,
          documentId: receipt.id,
          debitPaisa: difference < 0n ? -difference : 0n,
          creditPaisa: difference > 0n ? difference : 0n,
        },
      });
    await this.audit.record(tx, {
      tenantId: scope.tenantId,
      actorUserId: userId,
      action: type,
      entityType: "purchase",
      entityId: receipt.id,
      before: toJsonSafe({
        totalPaisa: receipt.totalPaisa,
        batches: before,
      }) as Prisma.InputJsonObject,
      after: toJsonSafe({
        status: voided ? "VOID" : receipt.status,
        totalPaisa: voided ? 0n : total,
        ...(edit ? { item: command.line } : remove ? { batchId: command.batchId } : {}),
      }) as Prisma.InputJsonObject,
    });
    return { id: receipt.id };
  }
}
@Module({ imports: [DocumentModule], controllers: [Purchasing] })
export class PurchaseModule {}
