import { randomUUID } from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import request from "supertest";
import { beforeAll, afterAll, it, expect } from "vitest";
import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";

let app: INestApplication;
let db: PrismaService;
const tenants: string[] = [];
let owner: PrismaClient | undefined;
const sharedId = randomUUID();
let token = "",
  other = "",
  taxCategoryId = "";
function client(auth = token) {
  const http = request(app.getHttpServer());
  return {
    get: (path: string) => http.get("/catalog" + path).auth(auth, { type: "bearer" }),
    post: (path: string, body: object) =>
      http
        .post("/catalog" + path)
        .auth(auth, { type: "bearer" })
        .send(body),
    put: (path: string, body: object) =>
      http
        .put("/catalog" + path)
        .auth(auth, { type: "bearer" })
        .send(body),
    delete: (path: string) => http.delete("/catalog" + path).auth(auth, { type: "bearer" }),
  };
}
const item = {
  brand: "Sample",
  generic: "Example",
  form: "Tablet",
  strength: "10 mg",
  manufacturer: "Factory",
  category: "General",
  taxCategory: "Test",
  unit: "Tablet",
  price: "12.50",
  units: [
    { name: "Strip", factor: 10 },
    { name: "Box", factor: 100 },
  ],
};

beforeAll(async () => {
  const module = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = module.createNestApplication({ logger: false });
  const host = new URL(app.get(ConfigService).getOrThrow<string>("DATABASE_URL")).hostname;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(host)) throw Error("Local database required");
  await app.init();
  db = app.get(PrismaService);
  async function signup() {
    const slug = "cat-" + randomUUID().slice(0, 8);
    const response = await request(app.getHttpServer())
      .post("/auth/signup")
      .send({
        businessName: slug,
        slug,
        email: slug + "@pharmix.test",
        password: "Catalog#2026",
        fullName: "Catalog Owner",
      })
      .expect(201);
    tenants.push(response.body.tenant.id);
    return response.body.accessToken;
  }
  token = await signup();
  other = await signup();
  for (const key of ["manufacturer", "category", "taxCategory"] as const) {
    const result = await client()
      .post("/references/" + key, { name: item[key] })
      .expect(201);
    if (key === "taxCategory") taxCategoryId = result.body.id;
  }
});
afterAll(async () => {
  for (const id of tenants) await db.withTenant(id, (tx) => tx.tenant.delete({ where: { id } }));
  if (owner) {
    await owner.globalMedicine.deleteMany({ where: { id: sharedId } });
    await owner.$disconnect();
  }
  await app?.close();
});

it("validates unit conversions, tenant references, prices and edits", async () => {
  await client()
    .post("/medicines", { ...item, units: [{ name: "tablet", factor: 3 }] })
    .expect(400);
  await client(other).post("/medicines", item).expect(400);
  const created = await client()
    .post("/medicines", { ...item, buyingPrice: "10.25" })
    .expect(201);
  await client()
    .put("/medicines/" + created.body.id, { ...item, price: "23.45" })
    .expect(200);
  const list = await client().get("?q=sample").expect(200);
  expect(list.body.items[0]).toMatchObject({ ...item, price: "23.45", buyingPrice: "10.25" });
  expect((await client(other).get("").expect(200)).body.items).toEqual([]);
  expect(await db.withTenant(tenants[1], (tx) => tx.medicineUnit.count())).toBe(0);
  const bad = await client()
    .post("/import", [item, { ...item, price: "1.234" }])
    .expect(201);
  expect(bad.body.errors).toHaveLength(2);
});

it("deletes unused medicines only within their pharmacy", async () => {
  const brand = "Deletion test";
  const created = await client()
    .post("/medicines", { ...item, brand })
    .expect(201);
  const medicineId: string = created.body.id;
  const path = "/medicines/" + medicineId;
  await client(other).delete(path).expect(404);

  const tenantId = tenants[0];
  const list = await db.withTenant(tenantId, async (tx) => {
    const list = await tx.priceList.create({ data: { tenantId, name: brand } });
    await tx.priceListItem.create({
      data: {
        tenantId,
        listId: list.id,
        medicineId,
        effective: new Date("2026-01-01"),
        rate: 1250n,
        discountBps: 0,
      },
    });
    return list;
  });
  try {
    await client().delete(path).expect(409);
    expect((await client().get("?q=Deletion%20test").expect(200)).body.items).toHaveLength(1);
  } finally {
    await db.withTenant(tenantId, (tx) => tx.priceList.delete({ where: { id: list.id } }));
  }
  await client().delete(path).expect(200);
  await client().delete(path).expect(404);
  expect((await client().get("?q=Deletion%20test").expect(200)).body.items).toEqual([]);
});

it("rejects foreign tax categories and overlapping rates", async () => {
  const data = {
    taxCategoryId,
    code: "SALES_TAX",
    buyerType: "ANY",
    rateBps: 125,
    validFrom: "2026-01-01",
  };
  await client(other).post("/rules", data).expect(400);
  await client().post("/rules", data).expect(201);
  await client()
    .post("/rules", { ...data, validFrom: "2026-07-01" })
    .expect(409);
});

it("allows separate pharmacy prices for a read-only shared medicine", async () => {
  const url = app.get(ConfigService).getOrThrow<string>("MIGRATION_DATABASE_URL");
  if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))
    throw Error("Local database required");
  owner = new PrismaClient({ datasourceUrl: url });
  const brand = "Shared " + sharedId;
  await owner.globalMedicine.create({
    data: {
      id: sharedId,
      brand,
      generic: item.generic,
      form: item.form,
      strength: item.strength,
      manufacturer: item.manufacturer,
    },
  });
  await expect(
    db.raw.globalMedicine.update({ where: { id: sharedId }, data: { brand: "Changed" } }),
  ).rejects.toThrow();
  for (const key of ["manufacturer", "category", "taxCategory"] as const) {
    await client(other)
      .post("/references/" + key, { name: item[key] })
      .expect(201);
  }
  for (const [auth, price] of [
    [token, "11.20"],
    [other, "25.00"],
  ]) {
    const api = client(auth);
    const path = "?scope=global&q=" + sharedId;
    expect((await api.get(path).expect(200)).body.items).toHaveLength(1);
    await api.post("/medicines", { ...item, brand, globalId: sharedId, price }).expect(201);
    expect((await api.get(path).expect(200)).body.items).toHaveLength(0);
    expect((await api.get("?q=" + sharedId).expect(200)).body.items[0].price).toBe(price);
  }
});

it("imports 10000 medicines and searches by brand, generic and barcode", async () => {
  for (let start = 0; start < 10000; start += 100) {
    const batch = Array.from({ length: 100 }, (_, index) => ({
      ...item,
      brand: "Catalog " + (start + index),
      generic: "Generic " + (start + index),
      barcode: "000" + (start + index),
    }));
    const response = await client().post("/import", batch).expect(201);
    expect(response.body.created).toBe(100);
  }
  const first = (await client().get("?q=Catalog%209&limit=10").expect(200)).body;
  expect(first).toMatchObject({ total: 1111, more: true });
  expect(first.items).toHaveLength(10);
  const last = (await client().get("?q=Catalog%209&limit=10&offset=1110").expect(200)).body;
  expect(last).toMatchObject({ total: 1111, more: false });
  expect(last.items).toHaveLength(1);
  await client().get("?limit=101").expect(400);
  for (const q of ["Catalog 9742", "Generic 9742", "0009742"]) {
    const start = performance.now();
    const result = await client()
      .get("?q=" + encodeURIComponent(q))
      .expect(200);
    const elapsed = performance.now() - start;
    expect(result.body.items[0].barcode).toBe("0009742");
    console.info("Catalog search", q, Math.round(elapsed), "ms");
    expect(elapsed).toBeLessThan(200);
  }
}, 120000);
