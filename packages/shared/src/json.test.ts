import { describe, expect, it } from "vitest";

import { MAX_SAFE_PAISA, UnsafePaisaError, toJsonSafe } from "./json";

describe("toJsonSafe", () => {
  it("converts bigint paisa to number", () => {
    expect(toJsonSafe(123450n)).toBe(123450);
    expect(toJsonSafe({ total: 999n, discount: 0n })).toEqual({ total: 999, discount: 0 });
  });

  it("walks nested arrays and objects", () => {
    const input = {
      items: [{ lineTotal: 500n }, { lineTotal: 700n }],
      summary: { grandTotal: 1200n, taxes: [{ amount: 200n }] },
    };

    expect(toJsonSafe(input)).toEqual({
      items: [{ lineTotal: 500 }, { lineTotal: 700 }],
      summary: { grandTotal: 1200, taxes: [{ amount: 200 }] },
    });
  });

  it("keeps the exact boundary value", () => {
    expect(toJsonSafe(MAX_SAFE_PAISA)).toBe(Number.MAX_SAFE_INTEGER);
    expect(toJsonSafe(-MAX_SAFE_PAISA)).toBe(-Number.MAX_SAFE_INTEGER);
  });

  it("throws instead of silently losing precision", () => {
    expect(() => toJsonSafe(MAX_SAFE_PAISA + 1n)).toThrow(UnsafePaisaError);
  });

  it("leaves dates and plain values alone", () => {
    const date = new Date("2026-12-11T00:00:00.000Z");
    expect(toJsonSafe(date)).toBe(date);
    expect(toJsonSafe(null)).toBeNull();
    expect(toJsonSafe("Rs 10.00")).toBe("Rs 10.00");
    expect(toJsonSafe(undefined)).toBeUndefined();
  });
});
