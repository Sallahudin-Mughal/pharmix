export const purchasingPath = "/app/purchasing";

export const purchaseTabs = [
  "New Purchase",
  "Suppliers",
  "Purchase History",
  "Returns",
  "Payments",
] as const;
export type PurchaseTab = (typeof purchaseTabs)[number] | "Goods receipts";

const tabSlugs: Record<PurchaseTab, string> = {
  "New Purchase": "",
  Suppliers: "suppliers",
  "Purchase History": "history",
  Returns: "returns",
  Payments: "payments",
  "Goods receipts": "receipts",
};

export function purchaseTabFromQuery(slug: string | null): PurchaseTab {
  return (
    [...purchaseTabs, "Goods receipts" as const].find((tab) => tabSlugs[tab] === slug) ??
    "New Purchase"
  );
}

export function purchaseTabHref(tab: PurchaseTab) {
  const slug = tabSlugs[tab];
  return slug ? `${purchasingPath}?tab=${slug}` : purchasingPath;
}
