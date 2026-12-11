import { describe, expect, it } from "vitest";

import {
  addTaxExclusive,
  allocate,
  extractTaxInclusive,
  formatPKR,
  fromPaisa,
  percentOf,
  sumPaisa,
  toPaisa,
} from "./money";

describe("toPaisa / fromPaisa", () => {
  it("converts whole and fractional rupees exactly", () => {
    expect(toPaisa("1234.5")).toBe(123450n);
    expect(toPaisa("0.05")).toBe(5n);
    expect(toPaisa(12)).toBe(1200n);
    expect(toPaisa("-3.25")).toBe(-325n);
  });

  it("rejects more than two decimals instead of rounding silently", () => {
    expect(() => toPaisa("1.234")).toThrow();
    expect(() => toPaisa("abc")).toThrow();
  });

  it("round-trips to a fixed two-decimal string", () => {
    expect(fromPaisa(123450n)).toBe("1234.50");
    expect(fromPaisa(-5n)).toBe("-0.05");
  });
});

describe("formatPKR", () => {
  it("formats with grouping and two decimals", () => {
    expect(formatPKR(123450n)).toBe("Rs 1,234.50");
    expect(formatPKR(1234507890n)).toBe("Rs 12,345,078.90");
    expect(formatPKR(-100n)).toBe("-Rs 1.00");
  });
});

describe("percentOf", () => {
  it("uses basis points", () => {
    expect(percentOf(100000n, 1700)).toBe(17000n); // 17 %
    expect(percentOf(100000n, 1750)).toBe(17500n); // 17.5 %
  });

  it("rounds half up", () => {
    expect(percentOf(100n, 1250)).toBe(13n); // 12.5 -> 13
    expect(percentOf(101n, 1250)).toBe(13n); // 12.625 -> 13
    expect(percentOf(50n, 1000)).toBe(5n);
  });
});

describe("tax", () => {
  it("adds tax to an exclusive base", () => {
    expect(addTaxExclusive(100000n, 1800)).toEqual({
      base: 100000n,
      tax: 18000n,
      total: 118000n,
    });
  });

  it("extracts tax from an inclusive total without drift", () => {
    const { base, tax } = extractTaxInclusive(118000n, 1800);
    expect(base).toBe(100000n);
    expect(tax).toBe(18000n);
    expect(base + tax).toBe(118000n);
  });

  it("keeps inclusive extraction balanced for awkward amounts", () => {
    for (const total of [1n, 7n, 999n, 123457n, 9999999n]) {
      for (const rate of [0, 500, 1700, 1800, 2500]) {
        const { base, tax } = extractTaxInclusive(total, rate);
        expect(base + tax).toBe(total);
      }
    }
  });
});

describe("allocate", () => {
  it("never loses or invents a paisa", () => {
    const total = 100n;
    const parts = allocate(total, [1n, 1n, 1n]);

    expect(parts).toEqual([34n, 33n, 33n]);
    expect(sumPaisa(parts)).toBe(total);
  });

  it("allocates proportionally with largest remainders", () => {
    const total = 12345n;
    const parts = allocate(total, [100n, 200n, 700n]);

    expect(sumPaisa(parts)).toBe(total);
    expect(parts[2]).toBeGreaterThan(parts[1]);
    expect(parts[1]).toBeGreaterThan(parts[0]);
  });

  it("handles zero weights by splitting equally", () => {
    const parts = allocate(10n, [0n, 0n, 0n]);
    expect(parts).toEqual([4n, 3n, 3n]);
    expect(sumPaisa(parts)).toBe(10n);
  });

  it("preserves the sign for refunds", () => {
    const parts = allocate(-100n, [1n, 1n, 1n]);
    expect(sumPaisa(parts)).toBe(-100n);
    expect(parts.every((part) => part <= 0n)).toBe(true);
  });

  it("returns no parts for no weights", () => {
    expect(allocate(100n, [])).toEqual([]);
  });
});
