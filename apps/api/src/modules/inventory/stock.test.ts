import { expect, it } from "vitest";
import { today, daysLeft, pickFefo } from "./stock";
const date = "2026-12-12";
const lot = (id: string, expiry: string, quantity = 5) => ({
  id,
  expiry: new Date(expiry),
  quantity,
  createdAt: new Date(date),
});
it("uses Pakistan midnight and inclusive expiry boundaries", () => {
  expect(today(new Date("2026-12-11T19:00:00Z"))).toBe(date);
  for (const days of [0, 1, 30, 60, 90, 91])
    expect(daysLeft(new Date(Date.parse(date) + days * 86400000), date)).toBe(days);
});
it("splits FEFO picks, excluding expired, empty and negative batches", () => {
  const lots = [
    lot("later", "2027-02-01"),
    lot("today", date),
    lot("empty", "2026-12-14", 0),
    lot("expired", "2025-01-01"),
    lot("next", "2026-12-15"),
    lot("negative", "2026-12-13", -2),
  ];
  expect(pickFefo(lots, 7, date)).toEqual([
    { batchId: "next", quantity: 5 },
    { batchId: "later", quantity: 2 },
  ]);
  expect(() => pickFefo(lots, 11, date)).toThrow("Not enough");
});
