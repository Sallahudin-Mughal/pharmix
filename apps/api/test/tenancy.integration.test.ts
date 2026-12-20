import { ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Test, type TestingModule } from "@nestjs/testing";
import cookieParser from "cookie-parser";
import type { INestApplication } from "@nestjs/common";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";

/**
 * Phase 2 done criteria, proven against a real Postgres:
 *
 *  - two pharmacies can sign up and each sees only its own rows;
 *  - the API refuses cross-tenant reads;
 *  - the runtime role (`pharma_app`) is blocked by RLS even with raw SQL;
 *  - anonymous requests and wrong passwords are rejected;
 *  - refresh rotation, reset and logout behave.
 *
 * Runs only against a local database so a stray CI variable can never point
 * this suite at production.
 */

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const alpha = {
  businessName: "Alpha Test Pharmacy",
  slug: `it-alpha-${suffix}`,
  fullName: "Alpha Owner",
  email: `alpha-${suffix}@pharmix.test`,
  password: "Alpha#2026x",
};

const beta = {
  businessName: "Beta Test Pharmacy",
  slug: `it-beta-${suffix}`,
  fullName: "Beta Owner",
  email: `beta-${suffix}@pharmix.test`,
  password: "Beta#2026x",
};

const betaNewPassword = "Beta#2027y";

let app: INestApplication;
let prisma: PrismaService;
let http: ReturnType<INestApplication["getHttpServer"]>;

let alphaId = "";
let betaId = "";
let betaRefresh = "";

const alphaAgent = () => request.agent(http as never);
const betaAgent = () => request.agent(http as never);

async function signup(
  agent: ReturnType<typeof alphaAgent>,
  input: typeof alpha,
): Promise<{ tenantId: string }> {
  const response = await agent.post("/api/v1/auth/signup").send(input).expect(201);
  return { tenantId: response.body.tenant.id };
}

beforeAll(async () => {
  const moduleRef: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix("api/v1");
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: false },
    }),
  );
  await app.init();

  const config = app.get(ConfigService);
  const databaseUrl = config.getOrThrow<string>("DATABASE_URL");
  const host = new URL(databaseUrl).hostname;
  if (!["localhost", "127.0.0.1", "::1", "[::1]"].includes(host)) {
    throw new Error(
      `Refusing to run destructive integration tests against DATABASE_URL host "${host}".`,
    );
  }

  prisma = app.get(PrismaService);
  http = app.getHttpServer();
});

afterAll(async () => {
  for (const tenantId of [alphaId, betaId]) {
    if (!tenantId) continue;
    try {
      await prisma.withTenant(tenantId, (tx) => tx.tenant.delete({ where: { id: tenantId } }));
    } catch (error) {
      console.warn(`Could not clean up test tenant ${tenantId}: ${(error as Error).message}`);
    }
  }

  await app?.close();
});

describe("Phase 2 tenancy", () => {
  it("signs up two pharmacies with separate owners", async () => {
    const first = await signup(alphaAgent(), alpha);
    const second = await signup(betaAgent(), beta);

    alphaId = first.tenantId;
    betaId = second.tenantId;

    expect(alphaId).not.toBe(betaId);
    expect(first.tenantId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("rejects an anonymous tenant read", async () => {
    await request(http as never)
      .get("/api/v1/tenant")
      .expect(401);
    await request(http as never)
      .get("/api/v1/tenant/members")
      .expect(401);
  });

  it("returns only the caller's pharmacy and staff", async () => {
    const agent = alphaAgent();
    await agent
      .post("/api/v1/auth/login")
      .send({ slug: alpha.slug, email: alpha.email, password: alpha.password })
      .expect(200);

    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body.tenant.id).toBe(alphaId);
    expect(me.body.user.email).toBe(alpha.email);

    const tenant = await agent.get("/api/v1/tenant").expect(200);
    expect(tenant.body.id).toBe(alphaId);
    expect(tenant.body.slug).toBe(alpha.slug);

    const members = await agent.get("/api/v1/tenant/members").expect(200);
    expect(members.body.members).toHaveLength(1);
    expect(members.body.members[0].email).toBe(alpha.email);

    const update = await agent
      .patch("/api/v1/tenant/settings")
      .send({ businessType: "BOTH", fbrIntegrationRequired: true })
      .expect(200);
    expect(update.body.businessType).toBe("BOTH");
    expect(update.body.fbrIntegrationRequired).toBe(true);
  });

  it("accepts a bearer access token as well as the cookie", async () => {
    const login = await request(http as never)
      .post("/api/v1/auth/login")
      .send({ slug: alpha.slug, email: alpha.email, password: alpha.password })
      .expect(200);

    const response = await request(http as never)
      .get("/api/v1/tenant")
      .set("Authorization", `Bearer ${login.body.accessToken}`)
      .expect(200);

    expect(response.body.id).toBe(alphaId);
  });

  it("rejects a wrong password without leaking whether the account exists", async () => {
    const response = await request(http as never)
      .post("/api/v1/auth/login")
      .send({ slug: alpha.slug, email: alpha.email, password: "definitely-wrong" })
      .expect(401);

    expect(response.body.message).toBe("Invalid pharmacy code, email or password");
  });

  it("blocks cross-tenant reads and writes at the database level", async () => {
    const tenants = await prisma.withTenant(alphaId, (tx) =>
      tx.tenant.findMany({ select: { id: true } }),
    );
    expect(tenants).toHaveLength(1);
    expect(tenants[0]?.id).toBe(alphaId);

    const other = await prisma.withTenant(alphaId, (tx) =>
      tx.tenant.findUnique({ where: { id: betaId } }),
    );
    expect(other).toBeNull();

    const otherUsers = await prisma.withTenant(alphaId, (tx) =>
      tx.user.findMany({ where: { tenantId: betaId } }),
    );
    expect(otherUsers).toHaveLength(0);

    const count = await prisma.withTenant(
      alphaId,
      (tx) => tx.$queryRaw<Array<{ count: number }>>`SELECT count(*)::int AS count FROM tenants`,
    );
    expect(count[0]?.count).toBe(1);

    await expect(
      prisma.withTenant(
        alphaId,
        (tx) =>
          tx.$executeRaw`INSERT INTO audit_logs (id, tenant_id, action, entity_type) VALUES (gen_random_uuid(), ${betaId}::uuid, 'CROSS_TENANT_TEST', 'test')`,
      ),
    ).rejects.toThrow();

    // Deletes are filtered rather than rejected: the other tenant's rows are
    // invisible to the USING clause, so zero rows match.
    const removed = await prisma.withTenant(betaId, (tx) =>
      tx.user.deleteMany({ where: { tenantId: alphaId } }),
    );
    expect(removed.count).toBe(0);

    const alphaUsers = await prisma.withTenant(alphaId, (tx) => tx.user.count());
    expect(alphaUsers).toBe(1);
  });

  it("returns zero rows when no tenant context is bound", async () => {
    const tenants = await prisma.raw.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM tenants
    `;
    const users = await prisma.raw.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count FROM users
    `;

    expect(tenants[0]?.count).toBe(0);
    expect(users[0]?.count).toBe(0);
  });

  it("rotates the refresh token and keeps the session alive", async () => {
    const agent = betaAgent();
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ slug: beta.slug, email: beta.email, password: beta.password })
      .expect(200);
    betaRefresh = login.body.refreshToken;

    const oldToken = betaRefresh;
    const refreshed = await agent.post("/api/v1/auth/refresh").send({}).expect(200);
    betaRefresh = refreshed.body.refreshToken;
    expect(betaRefresh).not.toBe(oldToken);
    expect(refreshed.body.tenant.id).toBe(betaId);

    // The old token is revoked after rotation.
    await request(http as never)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: oldToken })
      .expect(401);

    const me = await agent.get("/api/v1/auth/me").expect(200);
    expect(me.body.tenant.id).toBe(betaId);

    const refresh = () =>
      request(http as never)
        .post("/api/v1/auth/refresh")
        .send({ refreshToken: betaRefresh });
    const competing = await Promise.all([refresh(), refresh()]);
    expect(competing.map((response) => response.status).sort()).toEqual([200, 401]);
    betaRefresh = competing.find((response) => response.status === 200)!.body.refreshToken;
  });

  it("resets a password, revoking existing sessions", async () => {
    const forgot = await request(http as never)
      .post("/api/v1/auth/forgot-password")
      .send({ slug: beta.slug, email: beta.email })
      .expect(202);

    expect(forgot.body.devToken).toMatch(/^p1\./);

    await request(http as never)
      .post("/api/v1/auth/reset-password")
      .send({ token: forgot.body.devToken, password: betaNewPassword })
      .expect(200);

    await request(http as never)
      .post("/api/v1/auth/login")
      .send({ slug: beta.slug, email: beta.email, password: beta.password })
      .expect(401);

    const login = await request(http as never)
      .post("/api/v1/auth/login")
      .send({ slug: beta.slug, email: beta.email, password: betaNewPassword })
      .expect(200);

    expect(login.body.user.email).toBe(beta.email);

    // The refresh token issued before the reset must not work.
    await request(http as never)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: betaRefresh })
      .expect(401);
  });

  it("logs out by revoking the refresh token and clearing cookies", async () => {
    const agent = alphaAgent();
    const login = await agent
      .post("/api/v1/auth/login")
      .send({ slug: alpha.slug, email: alpha.email, password: alpha.password })
      .expect(200);

    await agent.post("/api/v1/auth/logout").send({}).expect(200);
    await agent.get("/api/v1/auth/me").expect(401);

    await request(http as never)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: login.body.refreshToken })
      .expect(401);
  });
});
