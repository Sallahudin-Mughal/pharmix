import { BadRequestException } from "../../common/runtime";

const dayMs = 86400000;
// All inventory dates use the pharmacy's Pakistan business day.
export function today(now = new Date()) {
  return new Date(now.getTime() + 5 * 3600000).toISOString().slice(0, 10);
}
export function daysLeft(expiry: Date, date: string) {
  return (expiry.getTime() - Date.parse(date)) / dayMs;
}
type Lot = { id: string; expiry: Date; quantity: number; createdAt: Date };
export function pickFefo(batches: Lot[], quantity: number, date: string) {
  const picks: { batchId: string; quantity: number }[] = [];
  let remaining = quantity;
  for (const b of [...batches].sort(
    (a, b) =>
      a.expiry.getTime() - b.expiry.getTime() ||
      a.createdAt.getTime() - b.createdAt.getTime() ||
      a.id.localeCompare(b.id),
  )) {
    if (b.quantity <= 0 || daysLeft(b.expiry, date) <= 0) continue;
    const units = Math.min(remaining, b.quantity);
    picks.push({ batchId: b.id, quantity: units });
    remaining -= units;
    if (!remaining) return picks;
  }
  throw new BadRequestException("Not enough unexpired stock");
}
