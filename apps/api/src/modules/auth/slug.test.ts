import { describe, expect, it } from "vitest";

import { normalizeEmail, normalizeSlug, SLUG_PATTERN, slugFromName } from "./slug";

describe("pharmacy codes", () => {
  it("normalises a name into a lowercase hyphenated code", () => {
    expect(normalizeSlug("  Al-Shifa Pharmacy! ")).toBe("al-shifa-pharmacy");
    expect(normalizeSlug("Noor___Pharmacy")).toBe("noor-pharmacy");
  });

  it("clamps to 32 characters and never ends with a hyphen", () => {
    const code = normalizeSlug("a very long pharmacy name that keeps going forever");
    expect(code.length).toBeLessThanOrEqual(32);
    expect(code.endsWith("-")).toBe(false);
    expect(SLUG_PATTERN.test(code)).toBe(true);
  });

  it("falls back to a usable code when the name has no letters", () => {
    expect(slugFromName("***")).toBe("pharmacy");
    expect(slugFromName("ab")).toBe("pharmacy");
  });

  it("accepts only 3–32 character lowercase codes", () => {
    expect(SLUG_PATTERN.test("al-shifa")).toBe(true);
    expect(SLUG_PATTERN.test("noor2-pharmacy")).toBe(true);
    expect(SLUG_PATTERN.test("ab")).toBe(false);
    expect(SLUG_PATTERN.test("-leading")).toBe(false);
    expect(SLUG_PATTERN.test("trailing-")).toBe(false);
    expect(SLUG_PATTERN.test("Al-Shifa")).toBe(false);
    expect(SLUG_PATTERN.test("double--hyphen")).toBe(false);
    expect(SLUG_PATTERN.test("a".repeat(33))).toBe(false);
  });

  it("normalises email case and whitespace", () => {
    expect(normalizeEmail(" Owner@AlShifa.Test ")).toBe("owner@alshifa.test");
  });
});
