type Pack = { name: string; factor: number };

export function wholesalePackKind(name: string): "Box" | "Carton" | undefined {
  const unit = name.trim().toLowerCase();
  if (unit === "box" || unit === "boxes") return "Box";
  if (unit === "carton" || unit === "cartons") return "Carton";
}

export function isWholesalePack(name: string): boolean {
  return wholesalePackKind(name) !== undefined;
}

export function wholesaleBoxFactor(unit: string | undefined, packs: readonly Pack[] = []) {
  if (unit && wholesalePackKind(unit) === "Box") return 1;
  return packs.find((pack) => wholesalePackKind(pack.name) === "Box")?.factor;
}

export function formatWholesaleBoxes(quantity: number, factor: number | undefined): string {
  if (!factor) return "Box conversion required";
  if (quantity < 0) return "−" + formatWholesaleBoxes(-quantity, factor);
  const whole = Math.floor(quantity / factor);
  const boxes = `${whole} ${whole === 1 ? "box" : "boxes"}`;
  return quantity % factor ? (whole ? `${boxes} + partial box` : "Partial box") : boxes;
}
