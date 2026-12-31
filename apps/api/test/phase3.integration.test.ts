import { TestApp } from "./next-app";
import { ConfigService } from "../next/common/runtime";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { PrismaService } from "../next/prisma/prisma.service";

/**
 * Phase 3 done criteria, proven against a real Postgres:
 *
 *  - a cashier's login exposes only the screens their role may use;
 *  - an owner sees every branch and can manage them;
 *  - 100 parallel document-number requests never collide;
 *  - branches, sequences and invites stay inside their tenant under RLS.
 */

const suffix = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const owner = {
  businessName: "Phase Three Pharmacy",
  slug: `it-p3-${suffix}`,
  fullName: "Phase Owner",
  email: `p3-owner-${suffix}@pharmix.test`,
  password: "Phase3#2026x",
};

const cashier = {
  fullName: "Phase Cashier",
  email: `p3-cashier-${suffix}@pharmix.test`,
  password: "Cashier#2026x",
};

const otherOwner = {
  businessName: "Other Three Pharmacy",
  slug: `it-p3b-${suffix}`,
  fullName: "Other Owner",
  email: `p3-other-${suffix}@pharmix.test`,
  password: "Other3#2026x",
};

let app: TestApp;
let prisma: PrismaService;
let http: ReturnType<TestApp["getHttpServer"]>;

let tenantId = "";
let otherTenantId = "";
let mainBranchId = "";

const agent = () => request.agent(http as never);

beforeAll(async () => {
  app = new TestApp();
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
  for (const id of [tenantId, otherTenantId]) {
    if (!id) continue;
    try {
      await prisma.withTenant(id, (tx) => tx.tenant.delete({ where: { id } }));
    } catch (error) {
      console.warn(`Could not clean up test tenant ${id}: ${(error as Error).message}`);
    }
  }

  await app?.close();
});

describe("Phase 3 branches, roles and numbering", () => {
  it("gives a new pharmacy a MAIN branch, owner permissions and feature flags", async () => {
    const response = await agent().post("/api/v1/auth/signup").send(owner).expect(201);

    tenantId = response.body.tenant.id;
    expect(response.body.permissions).toContain("branch.manage");
    expect(response.body.permissions).toContain("document.sequence.manage");
    expect(response.body.features["retail.pos"]).toBe(true);
    expect(response.body.features["wholesale.invoicing"]).toBe(false);

    const branches = await request(http as never)
      .get("/api/v1/branches")
      .set("Authorization", `Bearer ${response.body.accessToken}`)
      .expect(200);

    expect(branches.body.branches).toHaveLength(1);
    expect(branches.body.branches[0].code).toBe("MAIN");
    mainBranchId = branches.body.branches[0].id;
  });

  it("creates a second branch and refuses a duplicate code", async () => {
    const ownerAgent = agent();
    const session = await ownerAgent
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);
    expect(session.body.tenant.id).toBe(tenantId);

    const created = await ownerAgent
      .post("/api/v1/branches")
      .send({ name: "Phase Three DHA", code: "DHA2", address: "DHA Phase 5" })
      .expect(201);
    expect(created.body.code).toBe("DHA2");

    await ownerAgent
      .post("/api/v1/branches")
      .send({ name: "Duplicate Code", code: "DHA2" })
      .expect(409);

    const list = await ownerAgent.get("/api/v1/branches").expect(200);
    expect(list.body.branches).toHaveLength(2);
  });

  it("invites a cashier with access to one branch only", async () => {
    const ownerAgent = agent();
    await ownerAgent
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);

    const invited = await ownerAgent
      .post("/api/v1/tenant/members/invite")
      .send({
        email: cashier.email,
        fullName: cashier.fullName,
        phone: "03001234567",
        role: "CASHIER",
        branchIds: [mainBranchId],
      })
      .expect(201);

    expect(invited.body.devToken).toMatch(/^i1\./);
    const inviteUrl = new URL(invited.body.inviteUrl);
    expect(inviteUrl.pathname).toBe("/accept-invite");
    expect(inviteUrl.searchParams.get("token")).toBe(invited.body.devToken);

    const renewPath = `/api/v1/tenant/members/${invited.body.member.id}/invite-link`;
    const renewed = await ownerAgent.post(renewPath).expect(201);
    const renewedUrl = new URL(renewed.body.inviteUrl);
    const token = renewedUrl.searchParams.get("token");
    expect(renewedUrl.pathname).toBe("/accept-invite");
    expect(token).toMatch(/^i1\./);
    expect(token).not.toBe(invited.body.devToken);

    await request(http as never)
      .post("/api/v1/auth/accept-invite")
      .send({ token: invited.body.devToken, password: cashier.password })
      .expect(400);
    await request(http as never)
      .post("/api/v1/auth/accept-invite")
      .send({ token, password: cashier.password })
      .expect(200);
    await ownerAgent.post(renewPath).expect(404);
  });

  it("shows a cashier only permitted screens and one branch", async () => {
    const cashierAgent = agent();
    const session = await cashierAgent
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: cashier.email, password: cashier.password })
      .expect(200);

    expect(session.body.permissions).toEqual([
      "branch.view",
      "customer.view",
      "sale.create",
      "stock.view",
    ]);
    expect(session.body.permissions).not.toContain("member.view");
    expect(session.body.permissions).not.toContain("settings.view");
    expect(session.body.permissions).not.toContain("document.sequence.manage");

    const branches = await cashierAgent.get("/api/v1/branches").expect(200);
    expect(branches.body.branches).toHaveLength(1);
    expect(branches.body.branches[0].id).toBe(mainBranchId);

    await cashierAgent.get("/api/v1/tenant").expect(403);
    await cashierAgent.get("/api/v1/tenant/members").expect(403);
    await cashierAgent.get("/api/v1/document-sequences").expect(403);
    await cashierAgent
      .post("/api/v1/branches")
      .send({ name: "No Permission", code: "NOPE" })
      .expect(403);
    await cashierAgent
      .post("/api/v1/document-sequences/next")
      .send({ branchId: mainBranchId, docType: "SALE" })
      .expect(403);
  });

  it("edits staff and invalidates outstanding invitations and sessions on removal", async () => {
    const ownerAgent = agent();
    await ownerAgent
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);

    const inviteStaff = (name: string) =>
      ownerAgent
        .post("/api/v1/tenant/members/invite")
        .send({
          email: `${name}-${suffix}@pharmix.test`,
          fullName: name,
          phone: "03001234567",
          role: "CASHIER",
          branchIds: [mainBranchId],
        })
        .expect(201);

    const pending = await inviteStaff("pending");
    const pendingPath = `/api/v1/tenant/members/${pending.body.member.id}`;
    const edited = await ownerAgent
      .patch(pendingPath)
      .send({ fullName: "Updated Name", role: "PHARMACIST" })
      .expect(200);
    expect(edited.body).toMatchObject({
      fullName: "Updated Name",
      role: "PHARMACIST",
      status: "INVITED",
    });
    await ownerAgent.delete(pendingPath).expect(204);
    await agent()
      .post("/api/v1/auth/accept-invite")
      .send({ token: pending.body.devToken, password: cashier.password })
      .expect(400);

    const active = await inviteStaff("active");
    const staffAgent = agent();
    await staffAgent
      .post("/api/v1/auth/accept-invite")
      .send({ token: active.body.devToken, password: cashier.password })
      .expect(200);
    await staffAgent.get("/api/v1/branches").expect(200);
    await ownerAgent.delete(`/api/v1/tenant/members/${active.body.member.id}`).expect(204);
    await staffAgent.get("/api/v1/branches").expect(401);
  });

  it("allocates 100 parallel document numbers with no duplicates", async () => {
    const ownerAgent = agent();
    await ownerAgent
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);

    const responses = await Promise.all(
      Array.from({ length: 100 }, () =>
        ownerAgent
          .post("/api/v1/document-sequences/next")
          .send({ branchId: mainBranchId, docType: "SALE" })
          .expect(201),
      ),
    );

    const numbers = responses.map((response) => response.body.number as string);
    expect(new Set(numbers).size).toBe(100);

    const sequences = responses.map((response) => response.body.sequenceNo as number);
    expect(new Set(sequences).size).toBe(100);
    expect(Math.min(...sequences)).toBe(1);
    expect(Math.max(...sequences)).toBe(100);

    const now = new Date();
    const start = now.getUTCFullYear() - Number(now.getUTCMonth() < 6);
    expect(responses[0]?.body.fiscalYear).toBe(`${start}-${String(start + 1).slice(-2)}`);
    expect(numbers[0]).toMatch(/^MAIN-SALE-\d{6}$/);
  });

  it("keeps branches, sequences and invites behind tenant RLS", async () => {
    const other = await agent().post("/api/v1/auth/signup").send(otherOwner).expect(201);
    otherTenantId = other.body.tenant.id;

    const foreignBranches = await prisma.withTenant(tenantId, (tx) =>
      tx.branch.findMany({ where: { tenantId: otherTenantId } }),
    );
    expect(foreignBranches).toHaveLength(0);

    const foreignSequences = await prisma.withTenant(tenantId, (tx) =>
      tx.documentSequence.findMany({ where: { tenantId: otherTenantId } }),
    );
    expect(foreignSequences).toHaveLength(0);

    await expect(
      prisma.withTenant(
        tenantId,
        (tx) =>
          tx.$executeRaw`INSERT INTO branches (id, tenant_id, name, code, updated_at) VALUES (gen_random_uuid(), ${otherTenantId}::uuid, 'Cross', 'X1', now())`,
      ),
    ).rejects.toThrow();

    const ownSequences = await prisma.withTenant(tenantId, (tx) => tx.documentSequence.count());
    expect(ownSequences).toBe(1);
  });

  it("lets an owner toggle a feature flag for the whole tenant", async () => {
    const ownerAgent = agent();
    await ownerAgent
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);

    const off = await ownerAgent
      .patch("/api/v1/features")
      .send({ key: "retail.pos", enabled: false })
      .expect(200);
    expect(off.body.features["retail.pos"]).toBe(false);

    const me = await ownerAgent.get("/api/v1/auth/me").expect(200);
    expect(me.body.features["retail.pos"]).toBe(false);

    const on = await ownerAgent
      .patch("/api/v1/features")
      .send({ key: "retail.pos", enabled: true })
      .expect(200);
    expect(on.body.features["retail.pos"]).toBe(true);
  });

  it("applies changed business defaults and enforces the assigned plan", async () => {
    const client = agent();
    await client
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);
    await client.patch("/api/v1/tenant/settings").send({ businessType: "BOTH" }).expect(400);
    await prisma.withTenant(tenantId, (tx) =>
      tx.tenant.update({ where: { id: tenantId }, data: { businessType: "BOTH" } }),
    );
    await client
      .patch("/api/v1/tenant/settings")
      .send({ defaultWarrantyTerms: "  Warranty subject to original invoice.  " })
      .expect(200);
    const warranty = await client.get("/api/v1/auth/me").expect(200);
    expect(warranty.body.tenant).toMatchObject({
      businessType: "BOTH",
      defaultWarrantyTerms: "Warranty subject to original invoice.",
    });
    await client
      .patch("/api/v1/tenant/settings")
      .send({ defaultWarrantyTerms: "x".repeat(1001) })
      .expect(400);
    const cleared = await client
      .patch("/api/v1/tenant/settings")
      .send({ defaultWarrantyTerms: "" })
      .expect(200);
    expect(cleared.body.defaultWarrantyTerms).toBe("");
    const both = await client.get("/api/v1/features").expect(200);
    expect(both.body.features["wholesale.invoicing"]).toBe(true);
    const plans = app.get(ConfigService).getOrThrow<Record<string, string>>("TENANT_PLANS");
    plans[tenantId] = "RETAIL_BASIC";
    try {
      const me = await client.get("/api/v1/auth/me").expect(200);
      expect(me.body.features["wholesale.invoicing"]).toBe(false);
      await client
        .patch("/api/v1/features")
        .send({ key: "wholesale.invoicing", enabled: true })
        .expect(403);
      await client
        .post("/api/v1/document-sequences/next")
        .send({ branchId: mainBranchId, docType: "WSALE" })
        .expect(403);
    } finally {
      delete plans[tenantId];
    }
  });

  it("keeps one active branch during concurrent deactivations", async () => {
    const client = agent();
    await client
      .post("/api/v1/auth/login")
      .send({ slug: owner.slug, email: owner.email, password: owner.password })
      .expect(200);
    const list = await client.get("/api/v1/branches").expect(200);
    const responses = await Promise.all(
      list.body.branches.map(({ id }: { id: string }) => client.delete(`/api/v1/branches/${id}`)),
    );
    expect(responses.map((result) => result.status).sort()).toEqual([200, 400]);
  });
});
