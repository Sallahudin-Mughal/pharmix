import { describe, expect, it } from "vitest";

import { hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("verifies the correct password", () => {
    const stored = hashPassword("pharmix-demo");
    expect(verifyPassword("pharmix-demo", stored)).toBe(true);
  });

  it("rejects the wrong password", () => {
    const stored = hashPassword("pharmix-demo");
    expect(verifyPassword("pharmix-demo!", stored)).toBe(false);
  });

  it("salts every hash differently", () => {
    const a = hashPassword("same-password");
    const b = hashPassword("same-password");
    expect(a).not.toBe(b);
  });

  it("rejects short passwords and malformed hashes", () => {
    expect(() => hashPassword("short")).toThrow();
    expect(verifyPassword("anything", "not-a-hash")).toBe(false);
    expect(verifyPassword("anything", "scrypt$1$2$3$4")).toBe(false);
  });

  it("normalises unicode so the same typed password matches", () => {
    const stored = hashPassword("pässwort-2026");
    expect(verifyPassword("pa\u0308sswort-2026", stored)).toBe(true);
  });
});
