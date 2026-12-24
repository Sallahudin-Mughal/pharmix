import { randomUUID } from "node:crypto";
import { hashPassword } from "../src/common/crypto/password";
import sharp from "sharp";
import { PrescriptionFiles } from "../src/modules/pos/prescriptions";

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
let token = "",
  other = "";
function client(auth = token) {
  return request(app.getHttpServer()).post("/catalog/medicines").auth(auth, { type: "bearer" });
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
    const slug = "buy-" + randomUUID().slice(0, 8);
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
    await request(app.getHttpServer())
      .post("/catalog/references/" + key)
      .auth(token, { type: "bearer" })
      .send({ name: item[key] })
      .expect(201);
  }
});
afterAll(async () => {
  for (const id of tenants) await db.withTenant(id, (tx) => tx.tenant.delete({ where: { id } }));
  await app?.close();
});
it("isolates purchasing and reconciles receipts, FIFO, credits and returns", async () => {
  const http = request(app.getHttpServer());
  const branch = (await http.get("/branches").auth(token, { type: "bearer" }).expect(200)).body
    .branches[0].id;
  const url = "/purchasing/" + branch;
  const list = async () => (await http.get(url).auth(token, { type: "bearer" }).expect(200)).body;
  const post = (data: object, status = 201) =>
    http.post(url).auth(token, { type: "bearer" }).send(data).expect(status);
  await http.get(url).auth(other, { type: "bearer" }).expect(400);
  const medicineId = (await client().send(item).expect(201)).body.id;
  const supplierId = (
    await post({
      action: "supplier",
      name: "Factory",
      contact: "",
      ntn: "",
      strn: "",
      termsDays: 30,
    })
  ).body.id;
  const line = { medicineId, packs: 2, packSize: 10, packCostPaisa: "12.51" };
  const orderId = (await post({ action: "order", supplierId, lines: [line] })).body.id;
  const receipt = {
    action: "receive",
    supplierId,
    lines: [
      { ...line, batchNo: "A", expiry: "2099-01-01", bonus: 1, mrpPaisa: "16", tpPaisa: "14" },
    ],
  };
  await post({ ...receipt, orderId }, 400);
  await post({ action: "approve", orderId, supplierId });
  const first = (await post({ ...receipt, orderId })).body.id;
  await post({ ...receipt, orderId }, 400);
  const second = (await post(receipt)).body.id;
  const state = await list();
  expect(state.batches).toHaveLength(2);
  expect(state.batches[0]).toMatchObject({
    quantity: 30,
    packCostPaisa: 1251,
    packSize: 10,
    batchNo: "A",
  });
  const pay = { action: "pay", supplierId, amountPaisa: "30", method: "Cash" };
  await post(pay);
  const paid = await list();
  expect(paid.receipts).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: first, status: "PAID", paidPaisa: 2502 }),
      expect.objectContaining({ id: second, status: "PARTIAL", paidPaisa: 498 }),
    ]),
  );
  expect(paid.payments[0].paymentAllocationRows).toHaveLength(2);
  await post(pay, 400);
  const cheque = { ...pay, grnId: second, amountPaisa: "20.04", method: "Cheque" };
  await post(cheque, 400);
  await post({ ...cheque, chequeDate: "2026-12-15", chequeEncashDate: "2026-12-14" }, 400);
  const paymentId = (
    await post({ ...cheque, chequeDate: "2026-12-14", chequeEncashDate: "2026-12-15" })
  ).body.id;
  const pendingCheque = (await list()).payments.find(
    (payment: { id: string }) => payment.id === paymentId,
  );
  expect(pendingCheque).toMatchObject({
    chequeDate: "2026-12-14T00:00:00.000Z",
    chequeEncashDate: "2026-12-15T00:00:00.000Z",
    chequeClearedAt: null,
  });
  await post({ action: "clearCheque", paymentId });
  const clearedCheque = (await list()).payments.find(
    (payment: { id: string }) => payment.id === paymentId,
  );
  expect(clearedCheque.chequeClearedAt).toEqual(expect.any(String));
  await post({ action: "clearCheque", paymentId });
  const sameCheque = (await list()).payments.find(
    (payment: { id: string }) => payment.id === paymentId,
  );
  expect(sameCheque.chequeClearedAt).toBe(clearedCheque.chequeClearedAt);
  const ret = {
    action: "return",
    supplierId,
    batchId: state.batches[0].id,
    quantity: 31,
    reason: "Damaged",
  };
  await post(ret, 400);
  await post({ ...ret, quantity: 10 });
  const end = await list();
  expect(end.batches[0].quantity).toBe(20);
  expect(
    end.ledger.reduce(
      (n: number, r: { creditPaisa: number; debitPaisa: number }) =>
        n + r.creditPaisa - r.debitPaisa,
      0,
    ),
  ).toBe(-1251);
  expect(await db.withTenant(tenants[0], (tx) => tx.stockMovement.count())).toBe(3);
});

it("reconciles approved counts, blocks expired sales and flags stale counts and negative offline stock", async () => {
  const http = request(app.getHttpServer());
  const auth = { type: "bearer" } as const;
  const branchId = (await http.get("/branches").auth(token, auth)).body.branches[0].id;
  const url = "/inventory/" + branchId;
  const read = async () => (await http.get(url).auth(token, auth).expect(200)).body;
  const write = (path: string, body: object, status = 201) =>
    http
      .post(url + "/" + path)
      .auth(token, auth)
      .send(body)
      .expect(status);
  await http.get(url).auth(other, auth).expect(403);
  const medicineId = (
    await client()
      .send({ ...item, brand: "Count test" })
      .expect(201)
  ).body.id;
  const purchase = async (body: object) =>
    (
      await http
        .post("/purchasing/" + branchId)
        .auth(token, auth)
        .send(body)
        .expect(201)
    ).body;
  const supplierId = (
    await purchase({
      action: "supplier",
      name: "Inventory supplier",
      contact: "",
      ntn: "",
      strn: "",
      termsDays: 0,
    })
  ).id;
  await purchase({
    action: "receive",
    supplierId,
    lines: [
      {
        medicineId,
        packs: 2,
        packSize: 10,
        packCostPaisa: "10",
        batchNo: "Count",
        expiry: "2099-01-01",
        bonus: 0,
        mrpPaisa: "15",
        tpPaisa: "12",
      },
    ],
  });
  const stock = async () =>
    (await read()).medicines.find((m: { id: string }) => m.id === medicineId);
  const batchId = (await stock()).batches[0].id;
  const count = { batchId, expected: 20, counted: 17, reason: "Broken", kind: "DAMAGE" };
  const first = await write("counts", count);
  expect((await stock()).available).toBe(20);
  await write("counts", count, 409);
  const approval = { id: first.body.id, approve: true };
  await write("review", approval);
  await write("review", approval, 409);
  await write("levels", { medicineId, level: 17 });
  expect(await stock()).toMatchObject({
    available: 17,
    low: true,
    batches: [{ ledger: 17, quantity: 17 }],
  });
  await http
    .get(url + "/fefo")
    .query({ medicineId, quantity: 17 })
    .auth(token, auth)
    .expect(200);
  const pending = await write("counts", { ...count, expected: 17, counted: 16 });
  const tenantId = tenants[0];
  const movement = { tenantId, batchId, fromBranchId: branchId, documentId: randomUUID() };
  await db.withTenant(tenantId, async (tx) => {
    await tx.stockBatch.update({
      where: { id: batchId },
      data: { expiry: new Date("2001-01-01") },
    });
  });
  await http
    .get(url + "/fefo")
    .query({ medicineId, quantity: 1 })
    .auth(token, auth)
    .expect(400);
  await expect(
    db.withTenant(tenantId, (tx) =>
      tx.stockMovement.create({ data: { ...movement, type: "SALE", quantity: 1 } }),
    ),
  ).rejects.toThrow(/Expired batch/);
  await expect(
    db.withTenant(tenantId, (tx) =>
      tx.stockBatch.update({ where: { id: batchId }, data: { quantity: 50 } }),
    ),
  ).rejects.toThrow();
  await db.withTenant(tenantId, async (tx) => {
    await tx.stockBatch.update({ where: { id: batchId }, data: { quantity: -1 } });
    await tx.stockMovement.create({ data: { ...movement, type: "OFFLINE_RECON", quantity: 18 } });
  });
  expect((await write("review", { id: pending.body.id, approve: true })).body.status).toBe("STALE");
  expect((await read()).exceptions).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ kind: "NEGATIVE" }),
      expect.objectContaining({ kind: "STALE" }),
    ]),
  );
  expect(await stock()).toMatchObject({ available: 0, batches: [{ ledger: -1, quantity: -1 }] });
});

it("checks retail pricing, stock locks, manual batches, holds and split payments", async () => {
  const http = request(app.getHttpServer());
  const auth = { type: "bearer" } as const;
  const branch = (await http.get("/branches").auth(token, auth)).body.branches[0].id;
  const url = "/pos/" + branch;
  const post = (path: string, body: object) =>
    http
      .post(url + path)
      .auth(token, auth)
      .send(body);
  const get = (path: string) => http.get(url + path).auth(token, auth);
  await http
    .get(url + "/held")
    .auth(other, auth)
    .expect(403);
  const medicineId = (
    await client()
      .send({ ...item, brand: "POS test", barcode: "000000711" })
      .expect(201)
  ).body.id;
  const tenantId = tenants[0];
  const med = await db.withTenant(tenantId, (tx) =>
    tx.medicine.findUniqueOrThrow({ where: { id: medicineId } }),
  );
  await http
    .post("/catalog/rules")
    .auth(token, auth)
    .send({
      taxCategoryId: med.taxCategoryId,
      code: "SALES_TAX",
      buyerType: "ANY",
      rateBps: 1000,
      validFrom: "2020-01-01",
    })
    .expect(201);
  const purchase = (body: object) =>
    http
      .post("/purchasing/" + branch)
      .auth(token, auth)
      .send(body)
      .expect(201);
  const supplierId = (
    await purchase({
      action: "supplier",
      name: "POS supplier",
      contact: "",
      ntn: "",
      strn: "",
      termsDays: 0,
    })
  ).body.id;
  const line = {
    medicineId,
    packs: 1,
    packSize: 10,
    packCostPaisa: "65.25",
    bonus: 0,
    mrpPaisa: "150",
    tpPaisa: "80",
    expiry: "2099-02-01",
  };
  await purchase({
    action: "receive",
    supplierId,
    lines: [
      { ...line, batchNo: "later" },
      { ...line, batchNo: "first", expiry: "2099-01-01" },
      { ...line, batchNo: "cheap", mrpPaisa: "80", expiry: "2099-03-01" },
    ],
  });
  const products = (await get("/products?q=000000711").expect(200)).body;
  expect(products).toHaveLength(1);
  const form = products[0].form;
  expect((await get("/forms").expect(200)).body).toContain(form);
  expect(
    (await get("/products?q=000000711&form=" + encodeURIComponent(form) + "&page=0").expect(200))
      .body,
  ).toEqual(products);
  expect((await get("/products?q=000000711&form=unmatched").expect(200)).body).toEqual([]);
  const lots = products[0].stockBatchRows;
  const entry = { medicineId, unit: "Strip", quantity: 1, discountBps: 1000 };
  const cart = { items: [entry], discountBps: 500 };
  await post("/quote", { items: [{ ...entry, batchId: lots[2].id }] }).expect(400);
  const heldId = (await post("/hold", { cart }).expect(201)).body.id;
  expect((await get("/held/" + heldId).expect(200)).body.cart.items[0].unit).toBe("Strip");
  const q = (await post("/quote", cart).expect(201)).body;
  expect(q).toMatchObject({
    discountPaisa: 1813,
    taxPaisa: 1069,
    totalPaisa: 11800,
    roundOffPaisa: 44,
    items: [{ batchNo: "first", quantity: 10 }],
  });
  const checkout = {
    cart,
    heldId,
    requestId: randomUUID(),
    version: q.version,
    payments: [
      { method: "CASH", amountPaisa: 5000 },
      { method: "WALLET", amountPaisa: 6800 },
    ],
  };
  await post("/checkout", { ...checkout, payments: [] }).expect(400);
  const invoice = (await post("/checkout", checkout).expect(201)).body;
  expect((await post("/checkout", checkout).expect(201)).body.id).toBe(invoice.id);
  expect((await get("/held")).body).toHaveLength(0);
  const saved = await db.withTenant(tenantId, (tx) =>
    tx.sale.findUniqueOrThrow({
      where: { id: invoice.id },
      include: { saleItemRows: true, salePaymentRows: true, saleTaxRows: true },
    }),
  );
  expect(saved.saleItemRows[0]).toMatchObject({
    batchId: lots[0].id,
    costTotalPaisa: 6525n,
    unitPricePaisa: 1250n,
    discountPaisa: 1813n,
    mrpPaisa: 15000n,
  });
  expect(saved.salePaymentRows).toHaveLength(2);
  expect(saved.saleTaxRows[0].amountPaisa).toBe(1069n);
  const list = (await get("/receipts").expect(200)).body;
  expect(list).toMatchObject([{ id: invoice.id, totalPaisa: 11800 }]);
  const receipt = (await get("/receipts/" + invoice.id).expect(200)).body;
  expect(receipt).toMatchObject({
    number: invoice.number,
    totalPaisa: 11800,
    taxPaisa: 1069,
    roundOffPaisa: 44,
    saleItemRows: [{ batchNo: "first", unit: "Strip", quantity: 10, factor: 10 }],
  });
  expect(receipt.salePaymentRows).toHaveLength(2);
  expect(receipt.saleItemRows[0]).not.toHaveProperty("costTotalPaisa");
  await get("/receipts/" + randomUUID()).expect(404);
  await http
    .get(url + "/receipts/" + invoice.id)
    .auth(other, auth)
    .expect(403);
  await http.get(url + "/receipts/" + invoice.id).expect(401);
  const manual = { ...cart, items: [{ ...entry, batchId: lots[1].id }] };
  const version = (await post("/quote", manual).expect(201)).body.version;
  const concurrent = await Promise.all(
    [1, 2].map(() =>
      post("/checkout", {
        cart: manual,
        version,
        requestId: randomUUID(),
        payments: [{ method: "CARD", amountPaisa: 11800 }],
      }),
    ),
  );
  expect(concurrent.map((r) => r.status).sort()).toEqual([201, 400]);
  expect(
    await db.withTenant(tenantId, (tx) => tx.stockMovement.count({ where: { type: "SALE" } })),
  ).toBe(2);
  const codes = Array.from({ length: 5 }, (_, i) => "POS-FIVE-" + i);
  const lines = [];
  for (const barcode of codes) {
    const result = await client()
      .send({ ...item, brand: barcode, barcode })
      .expect(201);
    lines.push({ ...line, medicineId: result.body.id, batchNo: barcode });
  }
  await purchase({ action: "receive", supplierId, lines });
  const started = performance.now();
  const items = [];
  for (const barcode of codes) {
    const [product] = (await get("/products?q=" + barcode).expect(200)).body;
    items.push({ medicineId: product.id, unit: product.unit, quantity: 1 });
  }
  const five = (await post("/quote", { items }).expect(201)).body;
  expect(five).toMatchObject({
    subtotalPaisa: 6250,
    taxPaisa: 625,
    roundOffPaisa: 25,
    totalPaisa: 6900,
  });
  await post("/checkout", {
    requestId: randomUUID(),
    cart: { items },
    version: five.version,
    payments: [{ method: "CASH", amountPaisa: 6900 }],
  }).expect(201);
  const elapsed = performance.now() - started;
  console.info("Five barcode lookups through checkout (ms)", Math.round(elapsed));
  expect(elapsed).toBeLessThan(60000);
  for (const barcode of codes) {
    const [product] = (await get("/products?q=" + barcode).expect(200)).body;
    expect(product.stockBatchRows).toMatchObject([{ batchNo: barcode, quantity: 9 }]);
  }
  const initialShift = (await get("/shifts").expect(200)).body.active;
  expect(initialShift.report.expectedPaisa).toBe(11900);
  const closing = { action: "close", shiftId: initialShift.id, countedPaisa: 11950 };
  const closed = (await post("/shifts", closing).expect(201)).body;
  expect(closed.history[0]).toMatchObject({ expectedPaisa: 11900, countedPaisa: 11950 });
  await post("/shifts", closing).expect(409);
  await post("/shifts", { action: "open", openingPaisa: 500 }).expect(201);
  const customerId = (
    await post("/customers", { name: "Test customer", filerStatus: "UNREGISTERED" }).expect(201)
  ).body.id;
  const creditCart = { customerId, items: [{ ...items[0], quantity: 2 }] };
  async function creditSale(paid: number) {
    const price = (await post("/quote", creditCart).expect(201)).body;
    expect(price.totalPaisa).toBe(2800);
    return (
      await post("/checkout", {
        cart: creditCart,
        version: price.version,
        requestId: randomUUID(),
        payments: paid ? [{ method: "CASH", amountPaisa: paid }] : [],
      }).expect(201)
    ).body.id;
  }
  const one = await creditSale(800),
    two = await creditSale(0);
  const ledger = async () => (await get("/customers/" + customerId).expect(200)).body;
  expect((await ledger()).duePaisa).toBe(4800);
  const collection = { customerId, method: "CASH", amountPaisa: 2300, requestId: randomUUID() };
  await post("/collect", collection).expect(201);
  await post("/collect", collection).expect(201);
  expect((await ledger()).invoices).toMatchObject([{ id: two, duePaisa: 2500 }]);
  await post("/collect", {
    ...collection,
    requestId: randomUUID(),
    saleId: two,
    amountPaisa: 2600,
  }).expect(400);
  await post("/collect", {
    ...collection,
    requestId: randomUUID(),
    saleId: two,
    amountPaisa: 1200,
  }).expect(201);
  const saleItemId = (await get("/receipts/" + two)).body.saleItemRows[0].id;
  const ret = {
    requestId: randomUUID(),
    saleId: two,
    saleItemId,
    reason: "Test",
    method: "CASH",
    quantity: 1,
  };
  const note = (await post("/returns", ret).expect(201)).body;
  expect(note).toMatchObject({ amountPaisa: 1400, refundPaisa: 100 });
  expect(note.number).toBeTruthy();
  expect((await post("/returns", ret).expect(201)).body.id).toBe(note.id);
  await post("/returns", { ...ret, requestId: randomUUID() }).expect(201);
  await post("/returns", { ...ret, requestId: randomUUID() }).expect(400);
  const balance = await ledger();
  expect(balance.duePaisa).toBe(0);
  expect(
    balance.entries.reduce(
      (s: number, r: { debitPaisa: number; creditPaisa: number }) =>
        s + r.debitPaisa - r.creditPaisa,
      0,
    ),
  ).toBe(0);
  const returned = await db.withTenant(tenantId, (tx) =>
    tx.saleReturn.aggregate({ where: { saleId: two }, _sum: { costTotalPaisa: true } }),
  );
  expect(returned._sum.costTotalPaisa).toBe(1305n);
  expect((await get("/products?q=" + codes[0])).body[0].stockBatchRows[0].quantity).toBe(7);
  expect((await get("/shifts")).body.active.report.expectedPaisa).toBe(3300);
  const reports = "/reports/" + branch + "?kind=";
  const report = async (kind: string) =>
    (
      await http
        .get(reports + kind)
        .auth(token, auth)
        .expect(200)
    ).body;
  await http
    .get(reports + "overview")
    .auth(other, auth)
    .expect(403);
  await http
    .get(reports + "daily&from=2026-06-02&to=2026-06-01")
    .auth(token, auth)
    .expect(400);
  const dashboard = await report("overview");
  expect(dashboard).toMatchObject({ receivablePaisa: 0, notes: 2, refundPaisa: 1500 });
  const daily = await report("daily");
  expect(daily.rows[0]).toMatchObject({ bills: 5, returnedPaisa: 2800, netPaisa: 33300 });
  expect(dashboard.trend).toEqual(daily.rows);
  expect((await report("monthly")).rows[0].netPaisa).toBe(33300);
  expect((await report("tax")).rows[0].taxPaisa).toBe(3013);
  expect((await report("returns")).rows).toHaveLength(2);
  expect((await report("transactions")).rows).toHaveLength(7);
  expect((await report("daily&user=" + randomUUID())).rows).toHaveLength(0);
  expect((await report("purchases")).rows.length).toBeGreaterThan(0);
  for (const kind of ["stock", "expiry", "dead", "low"])
    expect((await report(kind)).rows).toBeInstanceOf(Array);
  await db.withTenant(tenantId, (tx) =>
    tx.sale.update({
      where: { id: invoice.id },
      data: { createdAt: new Date("2024-01-15T07:00:00Z") },
    }),
  );
  const historical = "profit&from=2024-01-01&to=2024-01-31";
  const profit = await report(historical);
  expect(profit.rows).toMatchObject([{ profitPaisa: 4162, costPaisa: 6525 }]);
  await db.withTenant(tenantId, (tx) =>
    tx.stockBatch.update({ where: { id: lots[0].id }, data: { packCostPaisa: 99999n } }),
  );
  expect((await report(historical)).rows).toEqual(profit.rows);
  const setup = "/onboarding/" + branch;
  const save = (body: object) => http.post(setup).auth(token, auth).send(body);
  await http.post(setup).auth(other, auth).send({ kind: "business", name: "Wrong" }).expect(400);
  await http
    .post("/platform")
    .auth(token, auth)
    .send({ action: "list", page: 0, search: "" })
    .expect(401);
  const batch = {
    barcode: codes[0],
    batch: "OPEN-01",
    expiry: "2099-01-01",
    units: "32",
    packSize: "10",
    cost: "100",
    mrp: "250",
  };
  await save({ kind: "stock", rows: [batch, { ...batch, barcode: "missing" }] }).expect(400);
  await save({ kind: "stock", rows: [batch] }).expect(201);
  await save({ kind: "stock", rows: [batch] }).expect(400);
  const rows = [{ name: "Opening Test", phone: "", balance: "100.25" }];
  await save({ kind: "customers", rows }).expect(201);
  await save({ kind: "suppliers", rows }).expect(201);
  const parties = await db.withTenant(tenantId, (tx) =>
    tx.ledgerEntry.findMany({ where: { type: "OPENING", branchId: branch } }),
  );
  const customer = parties.find((p) => p.partyType === "CUSTOMER")!.partyId;
  const supplier = parties.find((p) => p.partyType === "SUPPLIER")!.partyId;
  expect((await get("/customers/" + customer)).body.duePaisa).toBe(10025);
  await post("/collect", {
    customerId: customer,
    method: "CASH",
    amountPaisa: 25,
    requestId: randomUUID(),
  }).expect(201);
  expect((await get("/customers/" + customer)).body.duePaisa).toBe(10000);
  const payOpening = () =>
    http
      .post("/purchasing/" + branch)
      .auth(token, auth)
      .send({ action: "pay", supplierId: supplier, method: "Cash", amountPaisa: "100.25" });
  await payOpening().expect(201);
  await payOpening().expect(400);
  await http
    .get("/purchasing/" + branch)
    .auth(token, auth)
    .expect(200);
  await save({ kind: "complete", verified: true }).expect(201);
  await save({ kind: "stock", rows: [batch] }).expect(400);
  const rxPath = url + "/receipts/" + one + "/prescriptions";
  await http
    .post(rxPath)
    .auth(token, auth)
    .attach("image", Buffer.alloc(5242881), "oversize.jpg")
    .expect(413);
  await http
    .post(rxPath)
    .auth(token, auth)
    .attach("image", Buffer.from("fake"), "invalid.jpg")
    .expect(400);
  const photo = await sharp({ create: { width: 10, height: 10, channels: 3, background: "white" } })
    .jpeg()
    .withMetadata()
    .toBuffer();
  await http.post(rxPath).auth(token, auth).attach("image", photo, "invalid.png").expect(400);
  const rx = (
    await http.post(rxPath).auth(token, auth).attach("image", photo, "test.jpg").expect(201)
  ).body;
  const imagePath = "/prescriptions/" + rx.id;
  try {
    await http.get(url + imagePath).expect(401);
    await http
      .get(url + imagePath)
      .auth(other, auth)
      .expect(403);
    const file = (await get(imagePath).expect(200)).body;
    expect((await sharp(Buffer.from(file.image, "base64")).metadata()).exif).toBeUndefined();
    await db.withTenant(tenantId, (tx) =>
      tx.featureFlag.update({
        where: { tenantId_key: { tenantId, key: "prescriptions" } },
        data: { source: "MANUAL", enabled: false },
      }),
    );
    await get(imagePath).expect(403);
    await http.post(rxPath).auth(token, auth).attach("image", photo, "test.jpg").expect(403);
    expect((await get("/receipts/" + one)).body).not.toHaveProperty("prescriptionRows");
  } finally {
    await app.get(PrescriptionFiles).remove(tenantId, rx.id);
  }
});

it.runIf(process.env.TEST_PLATFORM_DATABASE_URL)(
  "audits platform support and enforces suspension on issued tokens",
  async () => {
    const http = request(app.getHttpServer());
    const password = randomUUID();
    const email = "test@pharmix.test";
    const tenantId = tenants[0];
    const auth = { type: "bearer" as const };
    const branch = (await http.get("/branches").auth(token, auth)).body.branches[0].id;
    process.env.PLATFORM_DATABASE_URL = process.env.TEST_PLATFORM_DATABASE_URL;
    process.env.PLATFORM_EMAIL = email;
    process.env.PLATFORM_PASSWORD_HASH = hashPassword(password);
    const login = await http.post("/platform/login").send({ email, password }).expect(201);
    const slug = "provisioned-" + randomUUID().slice(0, 8);
    const owner = { email: slug + "@pharmix.test", password: "NewOwner#2026", slug };
    const newPharmacy = {
      ...owner,
      businessName: "New Test Pharmacy",
      fullName: "Test Owner",
      businessType: "WHOLESALE",
    };
    const create = (bearer: string) =>
      http.post("/platform/pharmacies").auth(bearer, auth).send(newPharmacy);
    await create(token).expect(401);
    const provisioned = await create(login.body.token).expect(201);
    tenants.push(provisioned.body.tenant.id);
    expect(provisioned.body).toMatchObject({
      tenant: { slug, businessType: "WHOLESALE" },
      ownerEmail: owner.email,
    });
    expect(provisioned.body).not.toHaveProperty("accessToken");
    expect(provisioned.headers["set-cookie"]).toBeUndefined();
    await create(login.body.token).expect(409);
    const directory = await http
      .post("/platform")
      .auth(login.body.token, auth)
      .send({ action: "list", search: slug, page: 0 })
      .expect(201);
    expect(directory.body.rows).toMatchObject([{ slug, _count: { branches: 1, users: 1 } }]);
    const ownerSession = (await http.post("/auth/login").send(owner).expect(200)).body;
    const changeBusinessType = (bearer: string) =>
      http.post("/platform").auth(bearer, auth).send({
        action: "business_type",
        tenantId: provisioned.body.tenant.id,
        businessType: "BOTH",
        reason: "Enable retail and wholesale",
      });
    await changeBusinessType(ownerSession.accessToken).expect(401);
    expect((await changeBusinessType(login.body.token).expect(201)).body.businessType).toBe("BOTH");
    const updatedOwner = (await http.post("/auth/login").send(owner).expect(200)).body;
    expect(updatedOwner.tenant.businessType).toBe("BOTH");
    const ownerBranches = (
      await http.get("/branches").auth(ownerSession.accessToken, auth).expect(200)
    ).body.branches;
    expect(ownerBranches).toMatchObject([{ code: "MAIN" }]);
    const setup = await http
      .get("/onboarding/" + ownerBranches[0].id)
      .auth(ownerSession.accessToken, auth)
      .expect(200);
    expect(setup.body.access).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "platform.create_pharmacy",
          after: expect.objectContaining({ operator: email }),
        }),
      ]),
    );
    const act = (action: string) =>
      http
        .post("/platform")
        .auth(login.body.token, auth)
        .send({ action, tenantId, reason: "Testing role", search: "", page: 0 });
    expect((await act("list").expect(201)).body.rows.length).toBeGreaterThan(0);
    expect((await act("support").expect(201)).body.branches.length).toBeGreaterThan(0);
    await act("suspend").expect(201);
    await http.get("/branches").auth(token, auth).expect(403);
    await http.get("/branches").auth(other, auth).expect(200);
    await act("activate").expect(201);
    const history = (
      await http
        .get("/onboarding/" + branch)
        .auth(token, auth)
        .expect(200)
    ).body.access;
    expect(history.map((e: { action: string }) => e.action)).toContain("platform.support");
    await act("logout").expect(201);
    await act("list").expect(401);
    await create(login.body.token).expect(401);
  },
);
