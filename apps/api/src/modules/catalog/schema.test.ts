import { expect, it } from "vitest";
import { medicine, rule } from "./schema";
it("accepts an optional tax category and validates PKR prices", () => {
  const data = {
    brand: "Sample",
    generic: "Test",
    form: "Liquid",
    strength: "1 mg",
    manufacturer: "Lab",
    category: "General",
    unit: "Bottle",
    price: "12.50",
  };
  expect(medicine.safeParse(data).success).toBe(true);
  expect(medicine.safeParse({ ...data, taxCategory: null }).success).toBe(true);
  expect(medicine.safeParse({ ...data, taxCategory: "Test" }).success).toBe(true);
  expect(medicine.safeParse({ ...data, taxCategory: " " }).success).toBe(false);
  expect(medicine.safeParse({ ...data, taxCategory: "Test", price: "12.501" }).success).toBe(false);
  expect(medicine.safeParse({ ...data, taxCategory: "Test", buyingPrice: "0" }).success).toBe(true);
  for (const buyingPrice of ["-1", "12.501"]) {
    expect(medicine.safeParse({ ...data, taxCategory: "Test", buyingPrice }).success).toBe(false);
  }
});
it("rejects reversed dates", () => {
  expect(
    rule.safeParse({
      taxCategoryId: "00000000-0000-4000-8000-000000000001",
      code: "SALES_TAX",
      buyerType: "ANY",
      rateBps: 0,
      validFrom: "2026-10-01",
      validTo: "2026-09-30",
    }).success,
  ).toBe(false);
});
