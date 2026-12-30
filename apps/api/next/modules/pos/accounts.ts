import { BadRequestException, ConflictException, NotFoundException } from "../../common/runtime";
import { Prisma, type Sale, type Shift } from "@prisma/client";
import { allocate, roundHalfUpDivide, sumPaisa, toJsonSafe } from "@pharmix/shared";
import { z } from "zod";
import { id } from "../catalog/schema";
import { openingDue } from "../onboarding/opening";

type Tx = Prisma.TransactionClient;
type Scope = { tenantId: string; branchId: string; cashierId: string };
const money = z.number().int().nonnegative().safe();
const method = z.enum(["CASH", "CARD", "WALLET"]);
export const customerInput = z
  .object({
    name: z.string().trim().min(1).max(120),
    phone: z.string().trim().max(40).default(""),
    ntn: z.string().trim().max(40).default(""),
    strn: z.string().trim().max(40).default(""),
    filerStatus: z.enum(["UNREGISTERED", "FILER", "NON_FILER"]),
  })
  .strict();
export const recovery = z
  .object({
    requestId: id,
    customerId: id,
    saleId: id.optional(),
    method,
    amountPaisa: money.positive(),
  })
  .strict();
export const returnInput = z
  .object({
    requestId: id,
    saleId: id,
    saleItemId: id,
    quantity: z.number().int().positive().max(2147483647),
    reason: z.string().trim().min(1).max(200),
    method,
  })
  .strict();
export const shiftInput = z.discriminatedUnion("action", [
  z.object({ action: z.literal("open"), openingPaisa: money }),
  z.object({ action: z.literal("close"), shiftId: id, countedPaisa: money }),
]);
const party = ({ tenantId, branchId }: Scope, partyId: string) => ({
  tenantId,
  branchId,
  partyId,
  partyType: "CUSTOMER",
});
export const status = (net: bigint, paid: bigint) =>
  net === paid ? "PAID" : paid ? "PARTIAL" : "UNPAID";
const due = (s: Sale) => s.totalPaisa - s.returnedPaisa - (s.paidPaisa ?? s.totalPaisa);
export async function lockKey(tx: Tx, key: string) {
  await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))::text`);
}
export async function currentShift(tx: Tx, scope: Scope, opening?: number) {
  await lockKey(tx, "shift:" + scope.branchId + ":" + scope.cashierId);
  const active = await tx.shift.findFirst({ where: { ...scope, closedAt: null } });
  if (active && opening !== undefined) throw new ConflictException("Shift already open");
  return active ?? tx.shift.create({ data: { ...scope, openingPaisa: BigInt(opening ?? 0) } });
}
async function totals(tx: Tx, shift: Shift) {
  const shiftId = shift.id;
  const sales = await tx.sale.aggregate({
    where: { shiftId },
    _sum: { totalPaisa: true },
    _count: true,
  });
  const paid = await tx.salePayment.groupBy({
    by: ["method"],
    where: { sale: { shiftId } },
    _sum: { amountPaisa: true },
  });
  const collected = await tx.payment.groupBy({
    by: ["method"],
    where: { shiftId, partyType: "CUSTOMER" },
    _sum: { amountPaisa: true },
  });
  const refunds = await tx.saleReturn.groupBy({
    by: ["method"],
    where: { shiftId },
    _sum: { refundPaisa: true, amountPaisa: true },
  });
  const methods = method.options.map((method) => {
    const sales = paid.find((p) => p.method === method)?._sum.amountPaisa ?? 0n;
    const recoveries = collected.find((p) => p.method === method)?._sum.amountPaisa ?? 0n;
    const returned = refunds.find((p) => p.method === method)?._sum.refundPaisa ?? 0n;
    return { method, sales, recoveries, returned, net: sales + recoveries - returned };
  });
  return {
    methods,
    bills: sales._count,
    salesPaisa: sales._sum.totalPaisa ?? 0n,
    returnsPaisa: sumPaisa(refunds.map((r) => r._sum.amountPaisa ?? 0n)),
    expectedPaisa: shift.openingPaisa + methods[0].net,
  };
}
export async function shifts(tx: Tx, scope: Scope, input?: z.infer<typeof shiftInput>) {
  if (input?.action === "open") await currentShift(tx, scope, input.openingPaisa);
  else await lockKey(tx, "shift:" + scope.branchId + ":" + scope.cashierId);
  const active = await tx.shift.findFirst({ where: { ...scope, closedAt: null } });
  const report = active ? await totals(tx, active) : null;
  if (input?.action === "close") {
    if (!active || !report || active.id !== input.shiftId)
      throw new ConflictException("Shift changed. Reload the report.");
    await tx.shift.update({
      where: { id: active.id },
      data: {
        closedAt: new Date(),
        countedPaisa: BigInt(input.countedPaisa),
        expectedPaisa: report.expectedPaisa,
        report: toJsonSafe(report) as Prisma.InputJsonValue,
      },
    });
  }
  const history = await tx.shift.findMany({
    where: { ...scope, closedAt: { not: null } },
    orderBy: { closedAt: "desc" },
    take: 30,
  });
  return { active: active && input?.action !== "close" ? { ...active, report } : null, history };
}
export async function customer(tx: Tx, customerId: string) {
  const row = await tx.customer.findFirst({ where: { id: customerId } });
  if (!row) throw new NotFoundException("Customer unavailable");
  return row;
}
export async function account(tx: Tx, scope: Scope, customerId: string) {
  await customer(tx, customerId);
  const bills = await tx.sale.findMany({
    where: { branchId: scope.branchId, customerId, status: { notIn: ["PAID", "VOID"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  const invoices = bills.map((s) => ({
    id: s.id,
    number: s.number,
    duePaisa: due(s),
    days: Math.floor((Date.now() - s.createdAt.getTime()) / 86400000),
  }));
  const opening = await openingDue(tx, scope.branchId, "CUSTOMER", customerId);
  if (opening) invoices.unshift(opening);
  const entries = await tx.ledgerEntry.findMany({
    where: party(scope, customerId),
    orderBy: { createdAt: "desc" },
    take: 100,
  });
  return { invoices, entries, duePaisa: sumPaisa(invoices.map((i) => i.duePaisa)) };
}
async function entry(
  tx: Tx,
  scope: Scope,
  customerId: string,
  documentId: string,
  type: string,
  amount: bigint,
) {
  await tx.ledgerEntry.create({
    data: {
      ...party(scope, customerId),
      documentId,
      type,
      debitPaisa: amount > 0n ? amount : 0n,
      creditPaisa: amount < 0n ? -amount : 0n,
    },
  });
}
async function pay(
  tx: Tx,
  scope: Scope,
  customerId: string,
  method: string,
  amountPaisa: bigint,
  allocations: { documentId: string; amountPaisa: bigint }[],
  extra?: { shiftId: string; requestId: string },
) {
  const { id } = await tx.payment.create({
    data: {
      ...party(scope, customerId),
      method,
      amountPaisa,
      collectedBy: scope.cashierId,
      ...extra,
    },
  });
  await tx.paymentAllocation.createMany({
    data: allocations.map((a) => ({ ...a, tenantId: scope.tenantId, paymentId: id })),
  });
  await entry(tx, scope, customerId, id, "PAYMENT", -amountPaisa);
  return { id };
}
export async function postCustomerSale(
  tx: Tx,
  scope: Scope,
  customerId: string,
  saleId: string,
  total: bigint,
  payments: { method: string; amountPaisa: number }[],
) {
  await entry(tx, scope, customerId, saleId, "SALE", total);
  for (const p of payments)
    await pay(tx, scope, customerId, p.method, BigInt(p.amountPaisa), [
      { documentId: saleId, amountPaisa: BigInt(p.amountPaisa) },
    ]);
}
export async function collect(tx: Tx, scope: Scope, c: z.infer<typeof recovery>) {
  await lockKey(tx, c.requestId);
  const prior = await tx.payment.findFirst({
    where: { ...party(scope, c.customerId), requestId: c.requestId, collectedBy: scope.cashierId },
  });
  if (prior) return { id: prior.id };
  const shift = await currentShift(tx, scope);
  await lockKey(tx, c.customerId);
  await customer(tx, c.customerId);
  const sales = await tx.sale.findMany({
    where: {
      branchId: scope.branchId,
      customerId: c.customerId,
      id: c.saleId,
      status: { notIn: ["PAID", "VOID"] },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  let left = BigInt(c.amountPaisa);
  const allocations = [];
  const opening = await openingDue(tx, scope.branchId, "CUSTOMER", c.customerId);
  if (opening && (!c.saleId || c.saleId === opening.id)) {
    const amountPaisa = left < opening.duePaisa ? left : opening.duePaisa;
    allocations.push({ documentId: opening.id, amountPaisa });
    left -= amountPaisa;
  }
  for (const sale of sales) {
    if (!left) break;
    const amountPaisa = left < due(sale) ? left : due(sale);
    const paidPaisa = (sale.paidPaisa ?? 0n) + amountPaisa;
    await tx.sale.update({
      where: { id: sale.id },
      data: { paidPaisa, status: status(sale.totalPaisa - sale.returnedPaisa, paidPaisa) },
    });
    allocations.push({ documentId: sale.id, amountPaisa });
    left -= amountPaisa;
  }
  if (left) throw new BadRequestException("Payment exceeds outstanding amount");
  return pay(tx, scope, c.customerId, c.method, BigInt(c.amountPaisa), allocations, {
    shiftId: shift.id,
    requestId: c.requestId,
  });
}

export async function returnSale(
  tx: Tx,
  scope: Scope,
  c: z.infer<typeof returnInput>,
  number: () => Promise<{ number: string; fiscalYear: string }>,
  saleType: "RETAIL" | "WHOLESALE" = "RETAIL",
) {
  await lockKey(tx, c.requestId.toLowerCase());
  const select = { id: true, number: true, amountPaisa: true, refundPaisa: true };
  const prior = await tx.saleReturn.findFirst({
    where: { tenantId: scope.tenantId, requestId: c.requestId },
    select: {
      ...select,
      saleId: true,
      branchId: true,
      saleItemId: true,
      quantity: true,
      reason: true,
      method: true,
    },
  });
  const where = {
    tenantId: scope.tenantId,
    branchId: scope.branchId,
    id: c.saleId,
    saleType,
    cashierId: saleType === "RETAIL" ? scope.cashierId : undefined,
  };
  const original = await tx.sale.findFirst({ where, select: { customerId: true } });
  if (!original) throw new NotFoundException("Sale unavailable");
  if (prior) {
    if (
      prior.saleId !== c.saleId.toLowerCase() ||
      prior.branchId !== scope.branchId ||
      prior.saleItemId !== c.saleItemId.toLowerCase() ||
      prior.quantity !== c.quantity ||
      prior.reason !== c.reason ||
      prior.method !== c.method
    )
      throw new ConflictException("Request already used for another return");
    const { id, number, amountPaisa, refundPaisa } = prior;
    return { id, number, amountPaisa, refundPaisa };
  }
  const shiftId = saleType === "RETAIL" ? (await currentShift(tx, scope)).id : null;
  if (original.customerId) await lockKey(tx, original.customerId);
  const sale = await tx.sale.findFirstOrThrow({
    where,
    include: { saleItemRows: { orderBy: { id: "asc" } }, saleReturnRows: true },
  });
  if (sale.status === "VOID") throw new ConflictException("This invoice has been deleted.");
  const lines = sale.saleItemRows;
  const index = lines.findIndex((r) => r.id === c.saleItemId.toLowerCase());
  const line = lines[index];
  if (!line) throw new BadRequestException("Invalid receipt line");
  const before = sale.saleReturnRows
    .filter((r) => r.saleItemId === line.id)
    .reduce((n, r) => n + r.quantity, 0);
  const after = before + c.quantity;
  const paidUnits = line.quantity - line.bonusQuantity;
  if (after > paidUnits) throw new BadRequestException("Quantity exceeds remaining paid units");
  // Cumulative rounding preserves every paisa across multiple partial returns.
  const portion = (value: bigint) =>
    roundHalfUpDivide(value * BigInt(after), BigInt(paidUnits)) -
    roundHalfUpDivide(value * BigInt(before), BigInt(paidUnits));
  const amountPaisa = portion(
    allocate(
      sale.totalPaisa,
      lines.map((r) => r.lineTotalPaisa),
    )[index],
  );
  const refundPaisa = amountPaisa > due(sale) ? amountPaisa - due(sale) : 0n;
  const paidPaisa = (sale.paidPaisa ?? sale.totalPaisa) - refundPaisa;
  const returnedPaisa = sale.returnedPaisa + amountPaisa;
  const { number: code, fiscalYear } = await number();
  const note = await tx.saleReturn.create({
    data: {
      ...scope,
      ...c,
      shiftId,
      number: code,
      fiscalYear,
      amountPaisa,
      refundPaisa,
      costTotalPaisa: saleType === "RETAIL" ? portion(line.costTotalPaisa) : 0n,
      taxPaisa: portion(line.taxPaisa),
    },
    select,
  });
  await tx.sale.update({
    where: { id: sale.id },
    data: { returnedPaisa, paidPaisa, status: status(sale.totalPaisa - returnedPaisa, paidPaisa) },
  });
  if (saleType === "RETAIL") {
    const changed = await tx.stockBatch.updateMany({
      where: { id: line.batchId, branchId: scope.branchId, medicineId: line.medicineId },
      data: { quantity: { increment: c.quantity } },
    });
    if (!changed.count) throw new ConflictException("Original batch unavailable");
    await tx.stockMovement.create({
      data: {
        tenantId: scope.tenantId,
        toBranchId: scope.branchId,
        batchId: line.batchId,
        documentId: note.id,
        type: "RETURN",
        quantity: c.quantity,
      },
    });
  }
  if (sale.customerId) {
    await entry(tx, scope, sale.customerId, note.id, "CREDIT_NOTE", -amountPaisa);
    if (refundPaisa) await entry(tx, scope, sale.customerId, note.id, "REFUND", refundPaisa);
  }
  return note;
}
