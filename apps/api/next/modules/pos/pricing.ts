import { BadRequestException, ForbiddenException } from "../../common/runtime";
import {
  allocate,
  extractTaxInclusive,
  percentOf,
  roundHalfUpDivide,
  sumPaisa,
  MAX_SAFE_PAISA,
} from "@pharmix/shared";
import type { Medicine, StockBatch, TaxRule, MedicineUnit } from "@prisma/client";
import { z } from "zod";
import { pickFefo } from "../inventory/stock";
import { id } from "../catalog/schema";

const discount = z.number().int().min(0).max(10000).default(0);
export const cartSchema = z
  .object({
    customerId: id.optional(),
    buyerType: z.enum(["UNREGISTERED", "FILER", "NON_FILER"]).default("UNREGISTERED"),
    discountBps: discount,
    items: z
      .array(
        z
          .object({
            medicineId: id,
            unit: z.string().min(1).max(120),
            quantity: z.number().int().positive().max(1000000),
            batchId: id.optional(),
            discountBps: discount,
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();
export type Cart = z.infer<typeof cartSchema>;
type Product = Pick<
  Medicine,
  | "id"
  | "brand"
  | "form"
  | "strength"
  | "hsCode"
  | "pricePaisa"
  | "taxCategoryId"
  | "isTaxInclusive"
> & { units: Pick<MedicineUnit, "name" | "factor">[] };
type Lot = Pick<
  StockBatch,
  | "id"
  | "batchNo"
  | "medicineId"
  | "quantity"
  | "packCostPaisa"
  | "mrpPaisa"
  | "packSize"
  | "createdAt"
  | "expiry"
>;
export function priceCart(
  cart: Cart,
  medicines: Product[],
  lots: Lot[],
  rules: Pick<TaxRule, "taxCategoryId" | "buyerType" | "rateBps" | "code">[],
  date: string,
  canDiscount: boolean,
) {
  const stock = lots.map((b) => ({ ...b }));
  const lines = cart.items.map((item, index) => {
    const m = medicines.find((m) => m.id === item.medicineId);
    const unit = m?.units.find((u) => u.name === item.unit);
    if (!m || !unit) throw new BadRequestException("Medicine or unit changed. Select it again.");
    const quantity = item.quantity * unit.factor;
    if (quantity > 2147483647) throw new BadRequestException("Quantity too large");
    if (!canDiscount && (10000 - item.discountBps) * (10000 - cart.discountBps) < 90000000)
      throw new ForbiddenException("Combined discount exceeds your 10% limit");
    const gross = m.pricePaisa * BigInt(quantity);
    const itemDiscount = percentOf(gross, item.discountBps);
    const active = rules.filter((r) => r.taxCategoryId === m.taxCategoryId);
    const taxes = active.filter(
      (r) =>
        r.buyerType === cart.buyerType ||
        (r.buyerType === "ANY" &&
          !active.some((x) => x.code === r.code && x.buyerType === cart.buyerType)),
    );
    return {
      index,
      item,
      m,
      quantity,
      factor: unit.factor,
      itemDiscount,
      net: gross - itemDiscount,
      taxes,
    };
  });
  const bill = percentOf(sumPaisa(lines.map((l) => l.net)), cart.discountBps);
  const shares = allocate(
    bill,
    lines.map((l) => l.net),
  );
  // Reserve explicitly selected lots before distributing automatic lines.
  const items = [...lines]
    .sort((a, b) => Number(!!b.item.batchId) - Number(!!a.item.batchId))
    .flatMap((l) => {
      const { m, item, quantity, factor, taxes, index } = l;
      const candidates = stock.filter(
        (b) => b.medicineId === m.id && (!item.batchId || b.id === item.batchId),
      );
      const picks = pickFefo(candidates, quantity, date);
      const weights = picks.map((p) => BigInt(p.quantity));
      const discounts = allocate(l.itemDiscount, weights);
      const bases = weights.map((q, i) => m.pricePaisa * q - discounts[i]);
      const distributed = allocate(shares[index], bases);
      const taxRateBps = taxes.reduce((n, t) => n + t.rateBps, 0);
      return picks.map((pick, i) => {
        const batch = candidates.find((b) => b.id === pick.batchId)!;
        batch.quantity -= pick.quantity;
        const units = weights[i];
        const after = bases[i] - distributed[i];
        const basePaisa = m.isTaxInclusive ? extractTaxInclusive(after, taxRateBps).base : after;
        const amounts = m.isTaxInclusive
          ? allocate(
              after - basePaisa,
              taxes.map((t) => BigInt(t.rateBps)),
            )
          : taxes.map((t) => percentOf(basePaisa, t.rateBps));
        const taxPaisa = sumPaisa(amounts);
        const lineTotalPaisa = basePaisa + taxPaisa;
        if (lineTotalPaisa * BigInt(batch.packSize) > batch.mrpPaisa * units)
          throw new BadRequestException(m.brand + " exceeds MRP for batch " + batch.batchNo);
        return {
          index,
          medicineId: m.id,
          batchId: batch.id,
          batchNo: batch.batchNo,
          expiry: batch.expiry,
          label: [m.brand, m.strength, m.form].join(" "),
          unit: item.unit,
          factor,
          quantity: pick.quantity,
          unitPricePaisa: m.pricePaisa,
          discountPaisa: discounts[i] + distributed[i],
          billDiscountPaisa: distributed[i],
          taxRateBps,
          taxPaisa,
          lineTotalPaisa,
          costTotalPaisa: roundHalfUpDivide(batch.packCostPaisa * units, BigInt(batch.packSize)),
          mrpPaisa: batch.mrpPaisa,
          packSize: batch.packSize,
          hsCode: m.hsCode,
          taxes: taxes.map(({ code, rateBps }, j) => ({
            code,
            rateBps,
            basePaisa,
            amountPaisa: amounts[j],
          })),
        };
      });
    })
    .sort((a, b) => a.index - b.index);
  const taxPaisa = sumPaisa(items.map((i) => i.taxPaisa));
  const discountPaisa = sumPaisa(items.map((i) => i.discountPaisa));
  const before = sumPaisa(items.map((i) => i.lineTotalPaisa));
  const totalPaisa = roundHalfUpDivide(before, 100n) * 100n;
  const subtotalPaisa = before + discountPaisa - taxPaisa;
  if (
    [totalPaisa, subtotalPaisa, taxPaisa, ...items.map((i) => i.costTotalPaisa)].some(
      (v) => v > MAX_SAFE_PAISA,
    )
  )
    throw new BadRequestException("Bill exceeds supported amount");
  return {
    items,
    subtotalPaisa,
    discountPaisa,
    taxPaisa,
    roundOffPaisa: totalPaisa - before,
    totalPaisa,
  };
}
