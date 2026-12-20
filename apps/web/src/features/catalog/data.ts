import { request } from "@/lib/api";

export const groups = {
  manufacturer: "Manufacturer",
  category: "Category",
  taxCategory: "Tax category",
};
export type Group = keyof typeof groups;
export type Reference = { id: string; name: string };
export type Rule = {
  id: string;
  taxCategoryId: string;
  code: string;
  buyerType: string;
  rateBps: number;
  validFrom: string;
  validTo: string | null;
};
export type References = Record<Group, Reference[]> & { rules: Rule[] };
export type Medicine = {
  id: string;
  brand: string;
  generic: string;
  formula?: string | null;
  form: string;
  strength: string;
  barcode?: string | null;
  batchNo?: string | null;
  manufacturer: string;
  category?: string;
  taxCategory?: string;
  unit?: string;
  price?: string;
  buyingPrice?: string | null;
  receivedCost?: { packSize: number; packCost: string };
  globalId?: string | null;
  schedule?: string | null;
  controlled?: boolean;
  prescriptionRequired?: boolean;
  hsCode?: string | null;
  isTaxInclusive?: boolean;
  units?: { name: string; factor: number }[];
};
export type Page = { items: Medicine[]; more: boolean; total: number };
export type ImportResult = { created: number; errors: { index: number; message: string }[] };

export const catalog = {
  find: (scope: string, q: string, offset: number, limit = 50) =>
    request<Page>(
      "/catalog?" + new URLSearchParams({ scope, q, offset: String(offset), limit: String(limit) }),
    ),
  references: () => request<References>("/catalog/references"),
  save: (path: string, body: unknown, id?: string) =>
    request<{ id: string }>("/catalog/" + path + (id ? "/" + id : ""), {
      method: id ? "PUT" : "POST",
      body,
    }),
  remove: (path: string, id: string) =>
    request("/catalog/" + path + "/" + id, { method: "DELETE" }),
  importRows: (body: unknown[]) =>
    request<ImportResult>("/catalog/import", { method: "POST", body, timeoutMs: 30000 }),
};
export const selectStyle =
  "mt-1.5 block h-11 w-full rounded-md border border-line-strong bg-white px-3 text-[15px] font-normal";
export const labelStyle = "block text-small font-semibold text-charcoal-800";
export const groupKeys = Object.keys(groups) as Group[];
export const medicineGroups: Group[] = ["manufacturer", "category"];
