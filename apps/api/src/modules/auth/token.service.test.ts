import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { describe, expect, it } from "vitest";

import { TokenService } from "./token.service";

const TENANT_ID = "dd9e6a74-d8d1-4c30-8465-6aba2c774882";
const USER_ID = "d3ac3e1a-6a15-447e-bc1e-69549c4b5d4d";

function build(overrides: Record<string, unknown> = {}) {
  const values: Record<string, unknown> = {
    ACCESS_TOKEN_TTL_MINUTES: 15,
    REFRESH_TOKEN_TTL_DAYS: 30,
    PASSWORD_RESET_TTL_MINUTES: 30,
    ...overrides,
  };

  const config = {
    get: <T>(key: string, fallback?: T): T => (values[key] as T | undefined) ?? (fallback as T),
  } as unknown as ConfigService;

  const jwt = new JwtService({
    secret: "test-secret-that-is-long-enough-for-hs256",
    signOptions: { algorithm: "HS256", issuer: "pharmix", audience: "pharmix-web" },
    verifyOptions: { algorithms: ["HS256"], issuer: "pharmix", audience: "pharmix-web" },
  });

  return new TokenService(jwt, config);
}

describe("TokenService", () => {
  it("reads TTL values from configuration", () => {
    const tokens = build({
      ACCESS_TOKEN_TTL_MINUTES: 5,
      REFRESH_TOKEN_TTL_DAYS: 7,
      PASSWORD_RESET_TTL_MINUTES: 10,
    });

    expect(tokens.accessTtlSeconds).toBe(300);
    expect(tokens.refreshTtlMs).toBe(7 * 24 * 60 * 60 * 1000);
    expect(tokens.resetTtlMs).toBe(10 * 60 * 1000);
  });

  it("signs and verifies an access token", async () => {
    const tokens = build();
    const token = await tokens.signAccess({ id: USER_ID, tenantId: TENANT_ID, role: "OWNER" });
    const payload = await tokens.verifyAccess(token);

    expect(payload.sub).toBe(USER_ID);
    expect(payload.tid).toBe(TENANT_ID);
    expect(payload.role).toBe("OWNER");
    expect(payload.typ).toBe("access");
  });

  it("rejects a tampered access token", async () => {
    const tokens = build();
    const token = await tokens.signAccess({ id: USER_ID, tenantId: TENANT_ID, role: "OWNER" });
    const [header, payload, signature] = token.split(".");
    const forged = `${header}.${payload}.${signature?.slice(0, -2)}xx`;

    await expect(tokens.verifyAccess(forged)).rejects.toThrow();
  });

  it("creates unique opaque refresh tokens that carry the tenant", () => {
    const tokens = build();
    const first = tokens.createRefreshToken(TENANT_ID);
    const second = tokens.createRefreshToken(TENANT_ID);

    expect(first.token.startsWith(`r1.${TENANT_ID}.`)).toBe(true);
    expect(first.token).not.toBe(second.token);
    expect(first.expiresAt.getTime()).toBeGreaterThan(Date.now());

    const parsed = tokens.parseOpaqueToken(first.token, "r1");
    expect(parsed).toEqual({ tenantId: TENANT_ID, hash: tokens.hashToken(first.token) });
    expect(tokens.hashToken(first.token)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("creates password reset tokens under the p1 prefix", () => {
    const tokens = build();
    const reset = tokens.createResetToken(TENANT_ID);

    expect(reset.token.startsWith(`p1.${TENANT_ID}.`)).toBe(true);
    expect(tokens.parseOpaqueToken(reset.token, "p1")?.tenantId).toBe(TENANT_ID);
    // A refresh parser must not accept a reset token.
    expect(tokens.parseOpaqueToken(reset.token, "r1")).toBeNull();
  });

  it("rejects malformed opaque tokens", () => {
    const tokens = build();

    expect(tokens.parseOpaqueToken(undefined, "r1")).toBeNull();
    expect(tokens.parseOpaqueToken("", "r1")).toBeNull();
    expect(tokens.parseOpaqueToken(`r1.not-a-uuid.${"a".repeat(43)}`, "r1")).toBeNull();
    expect(tokens.parseOpaqueToken(`r2.${TENANT_ID}.${"a".repeat(43)}`, "r1")).toBeNull();
    expect(tokens.parseOpaqueToken(`r1.${TENANT_ID}.short`, "r1")).toBeNull();
    expect(tokens.parseOpaqueToken(`r1.${TENANT_ID}.${"a".repeat(43)}.extra`, "r1")).toBeNull();
  });
});
