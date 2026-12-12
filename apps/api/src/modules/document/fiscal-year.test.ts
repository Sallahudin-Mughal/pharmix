import { describe, expect, it } from "vitest";

import { fiscalYearFor, formatDocumentNumber } from "./fiscal-year";

describe("fiscalYearFor", () => {
  it("starts the fiscal year in July", () => {
    expect(fiscalYearFor(new Date("2026-06-30T23:59:59Z"))).toBe("2025-26");
    expect(fiscalYearFor(new Date("2026-07-01T00:00:00Z"))).toBe("2026-27");
  });

  it("crosses the calendar year inside one fiscal year", () => {
    expect(fiscalYearFor(new Date("2026-12-12T00:00:00Z"))).toBe("2026-27");
    expect(fiscalYearFor(new Date("2027-01-15T00:00:00Z"))).toBe("2026-27");
    expect(fiscalYearFor(new Date("2027-06-30T00:00:00Z"))).toBe("2026-27");
  });
});

describe("formatDocumentNumber", () => {
  it("zero-pads the numeric part to the configured width", () => {
    expect(formatDocumentNumber("MAIN-SALE", 1, 6)).toBe("MAIN-SALE-000001");
    expect(formatDocumentNumber("MAIN-SALE", 100, 6)).toBe("MAIN-SALE-000100");
    expect(formatDocumentNumber("MAIN-SALE", 1234567, 6)).toBe("MAIN-SALE-1234567");
  });
});
