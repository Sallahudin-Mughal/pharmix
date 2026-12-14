import { expect, it } from "vitest";
import { priceCart, type Cart } from "./pricing";

const date = "2026-12-12";
const m = {
  id: "m",
  brand: "Test",
  form: "Tablet",
  strength: "5",
  hsCode: null,
  pricePaisa: 110n,
  taxCategoryId: "t",
  isTaxInclusive: true,
  units: [{ name: "Tablet", factor: 1 }],
};
const lot = {
  id: "a",
  medicineId: "m",
  batchNo: "A",
  quantity: 3,
  packCostPaisa: 100n,
  mrpPaisa: 1000n,
  packSize: 3,
  createdAt: new Date(date),
  expiry: new Date("2027-01-01"),
};
const stock = [lot, { ...lot, id: "b", batchNo: "B", expiry: new Date("2027-02-01") }];
const rule = { code: "SALES_TAX", buyerType: "ANY", rateBps: 1800, taxCategoryId: "t" };
const rules = [rule, { ...rule, buyerType: "FILER", rateBps: 1000 }];
const row = { medicineId: "m", quantity: 1, unit: "Tablet", discountBps: 0 };
const cart: Cart = { buyerType: "FILER", items: [row], discountBps: 0 };
it("applies buyer-specific inclusive tax once and rounds cost only once", () => {
  const priced = priceCart(cart, [m], stock, rules, date, false);
  expect(priced.items[0]).toMatchObject({
    taxPaisa: 10n,
    costTotalPaisa: 33n,
    lineTotalPaisa: 110n,
  });
  expect(priced.roundOffPaisa).toBe(-10n);
});
it("enforces the combined cashier discount limit", () => {
  const over = { ...cart, discountBps: 600, items: [{ ...row, discountBps: 500 }] };
  expect(() => priceCart(over, [m], stock, rules, date, false)).toThrow("10%");
  expect(priceCart(over, [m], stock, rules, date, true).discountPaisa).toBe(12n);
});
it("reserves manual picks before FEFO and preserves the bill discount across five lines", () => {
  const priced = priceCart(
    { ...cart, discountBps: 100, items: [row, row, row, row, { ...row, batchId: "a" }] },
    [m],
    stock,
    rules,
    date,
    false,
  );
  expect(priced.items.map((i) => i.batchNo)).toEqual(["A", "A", "B", "B", "A"]);
  expect(priced.discountPaisa).toBe(6n);
  expect(priced.items.reduce((n, i) => n + i.lineTotalPaisa, 0n) + priced.roundOffPaisa).toBe(
    priced.totalPaisa,
  );
});
