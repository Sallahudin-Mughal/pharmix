import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { JwtService as LegacyJwt } from "@nestjs/jwt";
import { createServices, type Services } from "./routes";
import { handle, startupCode } from "./handler";
import { JsonLogger } from "./common/logger/json.logger";

describe("Next.js /api/v1 compatibility", () => {
  let s: Services;
  const secret = "unit-test-only-".repeat(4);
  beforeAll(() => {
    vi.stubEnv("DATABASE_URL", "postgresql://localhost:1/offline");
    vi.stubEnv("JWT_SECRET", secret);
    vi.spyOn(JsonLogger.prototype, "log").mockImplementation(() => {});
    s = createServices();
  });
  afterAll(async () => {
    await s?.prismaService.onModuleDestroy();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });
  function call(method: string, path: string, body?: string) {
    return handle(
      new Request("http://localhost/api/v1/" + path, {
        method,
        body,
        headers: { "content-type": "application/json", "x-request-id": "request-test" },
      }),
      path.split("/"),
      {},
      "127.0.0.1",
      s,
    );
  }
  it("keeps the original public boundary and protects every other endpoint", async () => {
    expect(s.routes).toHaveLength(92);
    expect(new Set(s.routes.map((r) => r.method + " " + r.path)).size).toBe(s.routes.length);
    expect(s.routes).toContainEqual(
      expect.objectContaining({
        method: "POST",
        path: "tenant/members/:id/invite-link",
        permissions: ["member.invite"],
      }),
    );
    expect(
      s.routes
        .filter((r) => r.public)
        .map((r) => r.method + " " + r.path)
        .sort(),
    ).toEqual([
      "GET auth/check-slug",
      "GET health",
      "POST auth/accept-invite",
      "POST auth/forgot-password",
      "POST auth/login",
      "POST auth/logout",
      "POST auth/refresh",
      "POST auth/reset-password",
      "POST auth/signup",
      "POST platform",
      "POST platform/login",
      "POST platform/pharmacies",
    ]);
    for (const r of s.routes.filter((r) => !r.public)) {
      const res = await call(r.method, r.path.replace(/:[^/]+/g, "test"));
      expect(res.status, r.path).toBe(401);
      expect(res.headers.get("cache-control")).toContain("no-store");
    }
  });
  it("rejects unknown DTO fields before attempting any database query", async () => {
    const res = await call(
      "POST",
      "auth/login",
      JSON.stringify({
        email: "abc@pharmix.test",
        slug: "demo",
        password: "example",
        unexpected: true,
      }),
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({
      code: "BadRequestException",
      message: ["property unexpected should not exist"],
      requestId: "request-test",
      path: "/api/v1/auth/login",
    });
  });
  it("accepts old access tokens and issues tokens that the previous verifier accepts", async () => {
    const old = new LegacyJwt({
      secret,
      signOptions: { algorithm: "HS256", issuer: "pharmix", audience: "pharmix-web" },
      verifyOptions: { algorithms: ["HS256"], issuer: "pharmix", audience: "pharmix-web" },
    });
    const claims = { sub: "user", tid: "tenant", typ: "access", role: "CASHIER" };
    expect(await s.tokenService.verifyAccess(old.sign(claims))).toMatchObject(claims);
    expect(
      old.verify(
        await s.tokenService.signAccess({ id: "user", tenantId: "tenant", role: "CASHIER" }),
      ),
    ).toMatchObject(claims);
  });
});

it("limits startup diagnostics to health and never includes secret values", async () => {
  vi.stubEnv("JWT_SECRET", "short-test-value");
  vi.stubEnv("DATABASE_URL", "postgresql://localhost:1/offline");
  vi.spyOn(JsonLogger.prototype, "error").mockImplementation(() => {});
  try {
    for (const path of ["health", "auth/login"]) {
      const response = await handle(
        new Request("http://localhost/api/v1/" + path, {
          method: path === "health" ? "GET" : "POST",
        }),
        path.split("/"),
        {},
        "127.0.0.1",
      );
      expect(response.status).toBe(500);
      const result = await response.json();
      expect(result.diagnostic).toBe(path === "health" ? "CONFIG_JWT_INVALID" : undefined);
      expect(JSON.stringify(result)).not.toContain("short-test-value");
    }
    expect(startupCode(Object.assign(new Error("private"), { errorCode: "P1001" }))).toBe(
      "DB_UNAVAILABLE",
    );
    expect(startupCode(new Error("Could not locate the Query Engine"))).toBe(
      "DB_ENGINE_UNAVAILABLE",
    );
  } finally {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  }
});
