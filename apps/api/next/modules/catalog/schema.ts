import { BadRequestException } from "../../common/runtime";
import { wholesalePackKind } from "@pharmix/shared";
import { z } from "zod";

const name = z
  .string()
  .trim()
  .min(1)
  .max(120)
  .regex(/^\P{Cc}+$/u);
export const referenceInput = z.object({ name }).strict();
export const id = z.string().uuid();
export const group = z.enum(["manufacturer", "category", "taxCategory"]);
const unitPrice = z
  .string()
  .trim()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Use a non-negative PKR amount with up to two decimals");
export const search = z
  .object({
    q: z.string().trim().max(120).default(""),
    offset: z.coerce.number().int().min(0).max(10000000).default(0),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    scope: z.enum(["local", "global"]).default("local"),
  })
  .strict();

export const medicine = z
  .object({
    brand: name,
    generic: name,
    formula: name.nullish(),
    form: name,
    strength: name,
    manufacturer: name,
    category: name,
    taxCategory: name.nullish(),
    barcode: name.nullish(),
    schedule: name.nullish(),
    hsCode: name.nullish(),
    controlled: z.boolean().default(false),
    prescriptionRequired: z.boolean().default(false),
    isTaxInclusive: z.boolean().default(false),
    price: unitPrice,
    buyingPrice: unitPrice.optional(),
    unit: name,
    globalId: id.nullish(),
    units: z
      .array(z.object({ name, factor: z.number().int().min(1).max(2147483647) }).strict())
      .max(12)
      .default([]),
  })
  .strict()
  .superRefine((item, ctx) => {
    const names = [item.unit, ...item.units.map((unit) => unit.name)].map((value) =>
      value.toLowerCase(),
    );
    if (new Set(names).size !== names.length)
      ctx.addIssue({ code: "custom", path: ["units"], message: "Unit names must be unique" });
    for (const [i, unit] of item.units.entries()) {
      if (unit.factor === 1 && wholesalePackKind(unit.name) !== "Box") {
        ctx.addIssue({
          code: "custom",
          path: ["units", i, "factor"],
          message: "A pack must contain at least two base units",
        });
      }
    }
  });

const date = z
  .string()
  .date()
  .transform((value) => new Date(value));
export const rule = z
  .object({
    taxCategoryId: id,
    code: z.enum(["SALES_TAX", "FURTHER_TAX", "ADV_236G", "ADV_236H"]),
    buyerType: z.enum(["FILER", "NON_FILER", "UNREGISTERED", "ANY"]),
    rateBps: z.number().int().min(0).max(10000),
    validFrom: date,
    validTo: date.nullish(),
  })
  .strict()
  .refine(
    (value) => !value.validTo || value.validTo >= value.validFrom,
    "End date precedes start date",
  );

export function issues(error: z.ZodError) {
  return error.issues
    .map((issue) => [issue.path.join("."), issue.message].filter(Boolean).join(" "))
    .join("; ");
}
export function parse<T extends z.ZodTypeAny>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (!result.success) throw new BadRequestException(issues(result.error));
  return result.data;
}
