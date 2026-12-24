import { randomUUID } from "node:crypto";

import { Test } from "@nestjs/testing";
import type { INestApplication } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import request from "supertest";
import { beforeAll, afterAll, describe, it, expect } from "vitest";

import { AppModule } from "../src/app.module";
import { PrismaService } from "../src/prisma/prisma.service";

/**
 * Phase 13 done criteria, proven against a real Postgres:
 *
 *  - customers carry type, drug licence, tax status and credit terms;
 *  - blocked accounts, expired licences, over-limit balances and overdue
 *    invoices stop credit sales unless an authorised override is recorded;
 *  - payments allocate FIFO or to a chosen invoice, idempotently;
 *  - aging, reminders, sales history and statements reconcile with the ledger;
 *  - bulk import posts opening balances;
 *  - customers and their credit stay inside the tenant under RLS.
 */

let app: INestApplication;
let db: PrismaService;
const tenants: string[] = [];

const suffix = randomUUID().slice(0, 8);
const item = {
  brand: "Customer test " + suffix,
  generic: "Example",
  form: "Tablet",
  strength: "10 mg",
  manufacturer: "Factory",
  category: "General",
  taxCategory: "Standard",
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
});
afterAll(async () => {
  for (const id of tenants) await db.withTenant(id, (tx) => tx.tenant.delete({ where: { id } }));
  await app?.close();
});

async function signup(prefix: string, businessType: "BOTH" | "WHOLESALE" = "BOTH") {
  const slug = prefix + "-" + randomUUID().slice(0, 8);
  const response = await request(app.getHttpServer())
    .post("/auth/signup")
    .send({
      businessName: slug,
      businessType,
      slug,
      email: slug + "@pharmix.test",
      password: "Customer#2026",
      fullName: "Customer Owner",
    })
    .expect(201);
  tenants.push(response.body.tenant.id);
  return response.body.accessToken as string;
}

describe("Phase 13 customers and credit control", () => {
  it("receives wholesale boxes and cartons while retaining legacy stock conversions", async () => {
    const http = request(app.getHttpServer());
    const auth = { type: "bearer" } as const;
    const token = await signup("packs", "WHOLESALE");
    const tenantId = tenants.at(-1)!;
    const branch = (await http.get("/branches").auth(token, auth).expect(200)).body.branches[0].id;
    const url = "/purchasing/" + branch;
    for (const [group, name] of [
      ["manufacturer", item.manufacturer],
      ["category", item.category],
      ["taxCategory", item.taxCategory],
    ]) {
      await http
        .post("/catalog/references/" + group)
        .auth(token, auth)
        .send({ name })
        .expect(201);
    }
    await http.post("/catalog/medicines").auth(token, auth).send(item).expect(400);
    const medicine = (
      await http
        .post("/catalog/medicines")
        .auth(token, auth)
        .send({
          ...item,
          unit: "Box",
          units: [{ name: "Carton", factor: 10 }],
        })
        .expect(201)
    ).body.id;
    const legacy = await db.withTenant(tenantId, async (tx) => {
      const boxed = await tx.medicine.findUniqueOrThrow({ where: { id: medicine } });
      const legacy = await tx.medicine.create({
        data: { ...boxed, id: randomUUID(), brand: boxed.brand + " legacy", unit: "Tablet" },
      });
      await tx.medicineUnit.create({
        data: { tenantId, medicineId: legacy.id, name: "Box", factor: 100 },
      });
      return legacy.id;
    });
    const supplierId = (
      await http
        .post(url)
        .auth(token, auth)
        .send({
          action: "supplier",
          name: "Pack supplier",
          contact: "",
          ntn: "",
          strn: "",
          termsDays: 0,
        })
        .expect(201)
    ).body.id;
    const receive = (lines: object[], expected = 201) =>
      http
        .post(url)
        .auth(token, auth)
        .send({ action: "receive", supplierId, lines })
        .expect(expected);
    const batch = {
      medicineId: medicine,
      packs: 2,
      packSize: 1,
      packCostPaisa: "12.00",
      batchNo: "BOX-1",
      expiry: "2099-01-01",
      bonus: 0,
      mrpPaisa: "20.00",
      tpPaisa: "15.00",
    };
    const stockOptions = async () =>
      (await http.get(`/wholesale/${branch}`).auth(token, auth).expect(200)).body.medicines;
    expect(await stockOptions()).toContainEqual(
      expect.objectContaining({ id: medicine, availableStock: 0 }),
    );
    await receive([batch], 400);
    await receive([{ ...batch, stockUnit: "Box" }]);
    const groupedPrices = {
      ...batch,
      batchNo: "GROUPED-PRICES",
      expiry: "2099-02-01",
      stockUnit: "Carton",
      packSize: 10,
      packCostPaisa: "1,920",
      mrpPaisa: " 2,750.00 ",
      tpPaisa: "2,330",
    };
    await receive([{ ...groupedPrices, tpPaisa: "2,33" }], 400);
    await receive([
      groupedPrices,
      { ...batch, batchNo: "CTN-1", stockUnit: "Carton", packSize: 10 },
      {
        ...batch,
        batchNo: "CTN-LEGACY",
        stockUnit: "Carton",
        packSize: 10,
        medicineId: legacy,
        bonus: 1,
      },
    ]);
    const snapshot = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(snapshot.batches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          batchNo: "GROUPED-PRICES",
          packCostPaisa: 192000,
          mrpPaisa: 275000,
          tpPaisa: 233000,
        }),
        expect.objectContaining({ batchNo: "BOX-1", quantity: 2, packSize: 1 }),
        expect.objectContaining({ batchNo: "CTN-1", quantity: 20, packSize: 10 }),
        expect.objectContaining({ batchNo: "CTN-LEGACY", quantity: 3000, packSize: 1000 }),
      ]),
    );
    const legacyBatch = snapshot.batches.find(
      (row: { batchNo: string }) => row.batchNo === "CTN-LEGACY",
    );
    await http
      .post(url)
      .auth(token, auth)
      .send({
        action: "return",
        supplierId,
        batchId: legacyBatch.id,
        stockUnit: "Box",
        quantity: 1,
        reason: "Fixture",
      })
      .expect(201);
    const returned = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(returned.batches.find((row: { id: string }) => row.id === legacyBatch.id).quantity).toBe(
      2900,
    );
    await db.withTenant(tenantId, (tx) =>
      tx.stockBatch.updateMany({
        where: { branchId: branch, batchNo: groupedPrices.batchNo },
        data: { expiry: new Date("2000-01-01") },
      }),
    );
    expect(await stockOptions()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: medicine, availableStock: 22 }),
        expect.objectContaining({ id: legacy, availableStock: 2900 }),
      ]),
    );
    const medicinePage = (await http.get("/catalog?limit=30").auth(token, auth).expect(200)).body;
    expect(medicinePage.items).toContainEqual(
      expect.objectContaining({
        id: legacy,
        buyingPrice: null,
        receivedCost: { packCost: "12.00", packSize: 1000 },
      }),
    );
    const customer = (
      await http
        .post("/customers/" + branch)
        .auth(token, auth)
        .send({
          action: "save",
          name: "Box test customer",
          customerType: "PHARMACY",
          phone: "03000020101",
          ntn: "",
          strn: "",
          filerStatus: "UNREGISTERED",
          licenseNo: "BOX-FIXTURE",
          licenseExpiry: "2099-01-01",
          creditLimit: "1000",
          creditDays: 7,
        })
        .expect(201)
    ).body.id;
    const invoice = {
      customerId: customer,
      items: [{ medicineId: medicine, unit: "Carton", quantity: 1 }],
    };
    // Hold a pricing read longer than Prisma's default transaction lifetime.
    let signalPricingLocked!: () => void;
    const pricingLocked = new Promise<void>((resolve) => {
      signalPricingLocked = resolve;
    });
    const holdPricing = db.withTenant(
      tenantId,
      async (tx) => {
        await tx.$executeRaw`LOCK TABLE price_lists IN ACCESS EXCLUSIVE MODE`;
        signalPricingLocked();
        await tx.$executeRaw`SELECT pg_sleep(6)`;
      },
      { timeout: 12000 },
    );
    await Promise.race([pricingLocked, holdPricing]);
    const [quoteResponse] = await Promise.all([
      http.post(`/wholesale/${branch}/quote`).auth(token, auth).send(invoice).expect(201),
      holdPricing,
    ]);
    const quote = quoteResponse.body;
    expect(quote).toMatchObject({ issues: [], totalPaisa: 4200, lines: [{ paidUnits: 10 }] });
    const postPurchase = (values: object, status = 201) =>
      http
        .post(url)
        .auth(token, auth)
        .send({ supplierId, ...values })
        .expect(status);
    const boxBatch = snapshot.batches.find((row: { batchNo: string }) => row.batchNo === "BOX-1");
    await postPurchase({
      action: "correctStock",
      batchId: boxBatch.id,
      line: {
        ...batch,
        stockUnit: "Box",
        packs: 3,
        packCostPaisa: "10.00",
        batchNo: "BOX-CORRECTED",
      },
    });
    const corrected = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(corrected.batches).toContainEqual(
      expect.objectContaining({ id: boxBatch.id, batchNo: "BOX-CORRECTED", quantity: 3 }),
    );
    expect(corrected.receipts).toContainEqual(
      expect.objectContaining({ id: boxBatch.item.grnId, totalPaisa: 3000 }),
    );
    expect(corrected.ledger).toContainEqual(
      expect.objectContaining({
        documentId: boxBatch.item.grnId,
        type: "PURCHASE_CORRECTION",
        creditPaisa: 600,
      }),
    );
    await postPurchase({ action: "voidReceipt", grnId: legacyBatch.item.grnId }, 400);
    await postPurchase({ action: "voidReceipt", grnId: boxBatch.item.grnId });
    await postPurchase({ action: "voidReceipt", grnId: boxBatch.item.grnId }, 400);
    await postPurchase(
      { action: "pay", grnId: boxBatch.item.grnId, method: "Cash", amountPaisa: "1.00" },
      400,
    );
    const voided = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(voided.batches).toContainEqual(
      expect.objectContaining({ id: boxBatch.id, quantity: 0 }),
    );
    expect(voided.receipts).toContainEqual(
      expect.objectContaining({ id: boxBatch.item.grnId, status: "VOID" }),
    );
    expect(voided.ledger).toContainEqual(
      expect.objectContaining({
        documentId: boxBatch.item.grnId,
        type: "PURCHASE_VOID",
        debitPaisa: 3000,
      }),
    );
    const multiReceipt = (
      await receive([
        { ...batch, stockUnit: "Box", batchNo: "REMOVE-ONE" },
        { ...batch, stockUnit: "Box", batchNo: "KEEP-ONE" },
      ])
    ).body.id;
    const multi = (await http.get(url).auth(token, auth).expect(200)).body;
    const remove = multi.batches.find((row: { batchNo: string }) => row.batchNo === "REMOVE-ONE");
    await postPurchase({ action: "removeBatch", batchId: remove.id });
    await postPurchase({ action: "removeBatch", batchId: remove.id }, 400);
    const remaining = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(remaining.batches).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: remove.id, quantity: 0 }),
        expect.objectContaining({ batchNo: "KEEP-ONE", quantity: 2 }),
      ]),
    );
    expect(remaining.receipts).toContainEqual(
      expect.objectContaining({ id: multiReceipt, totalPaisa: 2400, status: "UNPAID" }),
    );
    await postPurchase({
      action: "pay",
      grnId: multiReceipt,
      method: "Cash",
      amountPaisa: "24.00",
    });
    await postPurchase({ action: "voidReceipt", grnId: multiReceipt }, 400);
    const singleReceipt = (await receive([{ ...batch, stockUnit: "Box", batchNo: "REMOVE-LAST" }]))
      .body.id;
    const single = (await http.get(url).auth(token, auth).expect(200)).body.batches.find(
      (row: { batchNo: string }) => row.batchNo === "REMOVE-LAST",
    );
    // Exercise a supplier lock that outlasts Prisma's default five-second transaction.
    async function afterSupplierLock<T>(submit: () => PromiseLike<T>) {
      let signalLocked!: () => void;
      const locked = new Promise<void>((resolve) => {
        signalLocked = resolve;
      });
      const holder = db.withTenant(
        tenantId,
        async (tx) => {
          await tx.$queryRaw`SELECT id FROM suppliers WHERE id=${supplierId}::uuid FOR UPDATE`;
          signalLocked();
          await tx.$executeRaw`SELECT pg_sleep(6)`;
        },
        { timeout: 12000 },
      );
      await Promise.race([locked, holder]);
      const [response] = await Promise.all([submit(), holder]);
      return response;
    }
    await afterSupplierLock(() => postPurchase({ action: "removeBatch", batchId: single.id }));
    const removedLast = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(removedLast.receipts).toContainEqual(
      expect.objectContaining({ id: singleReceipt, status: "VOID" }),
    );
    expect(removedLast.ledger).toContainEqual(
      expect.objectContaining({
        documentId: singleReceipt,
        type: "PURCHASE_BATCH_REMOVED",
        debitPaisa: 2400,
      }),
    );
    const bulk = Array.from({ length: 50 }, (_, i) => ({
      ...batch,
      stockUnit: "Box",
      batchNo: `BULK-${i + 1}`,
    }));
    await receive([...bulk.slice(0, 49), { ...bulk[49], expiry: "2000-01-01" }], 400);
    const rejected = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(rejected.receipts).toHaveLength(removedLast.receipts.length);
    expect(rejected.batches).toHaveLength(removedLast.batches.length);
    const receivedBulk = await afterSupplierLock(() => receive(bulk));
    const posted = (await http.get(url).auth(token, auth).expect(200)).body;
    expect(posted.receipts).toContainEqual(
      expect.objectContaining({ id: receivedBulk.body.id, totalPaisa: 120000 }),
    );
    expect(
      posted.batches.filter(
        (row: { item: { grnId: string } }) => row.item.grnId === receivedBulk.body.id,
      ),
    ).toHaveLength(50);
    const wholesalePath = `/wholesale/${branch}`;
    const previewInvoice = () =>
      http.post(`${wholesalePath}/quote`).auth(token, auth).send(invoice).expect(201);
    const beforeSale = (await previewInvoice()).body;
    const checkoutInvoice = (payment: string, version: string, items = invoice.items) =>
      http
        .post(`${wholesalePath}/checkout`)
        .auth(token, auth)
        .send({
          invoice: { ...invoice, items },
          version,
          payment,
          requestId: randomUUID(),
        })
        .expect(201);
    const savedInvoice = (await checkoutInvoice("CREDIT", beforeSale.version)).body;
    const invoiceUrl = `${wholesalePath}/invoices/${savedInvoice.id}`;
    const updated = (
      await http
        .patch(invoiceUrl)
        .auth(token, auth)
        .send({ remarks: "Updated packing instructions" })
        .expect(200)
    ).body;
    expect(updated).toMatchObject({
      number: savedInvoice.number,
      totalPaisa: savedInvoice.totalPaisa,
      details: { remarks: "Updated packing instructions" },
    });
    await http.delete(invoiceUrl).auth(token, auth).expect(200);
    await http.delete(invoiceUrl).auth(token, auth).expect(200);
    await http.get(invoiceUrl).auth(token, auth).expect(404);
    const afterDelete = (await previewInvoice()).body;
    expect(afterDelete).toMatchObject({
      version: beforeSale.version,
      credit: { outstandingPaisa: 0 },
    });
    const recentAfterDelete = (await http.get(wholesalePath).auth(token, auth).expect(200)).body
      .recent;
    expect(recentAfterDelete).not.toContainEqual(expect.objectContaining({ id: savedInvoice.id }));
    await http.get(`${wholesalePath}/rates/${customer}`).auth(token, auth).expect(200);
    const manualItems = invoice.items.map((item) => ({
      ...item,
      manualRate: "123.45",
      manualDiscount: "3.45",
      manualBonusPacks: 1,
    }));
    const manualQuote = (
      await http
        .post(`${wholesalePath}/quote`)
        .auth(token, auth)
        .send({ customerId: customer, items: manualItems })
        .expect(201)
    ).body;
    expect(manualQuote).toMatchObject({
      subtotalPaisa: 12345,
      discountPaisa: 345,
      totalPaisa: 12000,
      lines: [{ packRatePaisa: 12345, list: "Manual rate", bonus: 10 }],
    });
    const paidInvoice = (await checkoutInvoice("CASH", manualQuote.version, manualItems)).body;
    expect(paidInvoice).toMatchObject({ totalPaisa: 12000, paidPaisa: 12000 });
    const printed = (
      await http.get(`${wholesalePath}/invoices/${paidInvoice.id}`).auth(token, auth).expect(200)
    ).body;
    expect(printed.totalPaisa).toBe(12000);
    expect(
      printed.lines.reduce(
        (total: number, line: { bonusUnits: number }) => total + line.bonusUnits,
        0,
      ),
    ).toBe(10);
    const receivedBonus = await db.withTenant(tenantId, (tx) =>
      tx.stockMovement.aggregate({
        where: { documentId: paidInvoice.id, type: "SALE_BONUS" },
        _sum: { quantity: true },
      }),
    );
    expect(receivedBonus._sum.quantity).toBe(10);
    const unavailableBonus = (
      await http
        .post(`${wholesalePath}/quote`)
        .auth(token, auth)
        .send({
          customerId: customer,
          items: manualItems.map((item) => ({ ...item, manualBonusPacks: 100000 })),
        })
        .expect(201)
    ).body;
    expect(unavailableBonus).toMatchObject({
      version: null,
      issues: [{ medicineId: medicine, message: expect.stringContaining("plus bonus stock") }],
    });
    expect(
      printed.lines.reduce(
        (total: number, line: { discountPaisa: number }) => total + line.discountPaisa,
        0,
      ),
    ).toBe(345);
    await http.delete(`${wholesalePath}/invoices/${paidInvoice.id}`).auth(token, auth).expect(409);
    await http
      .get("/reports/" + branch + "?kind=stock")
      .auth(token, auth)
      .expect(200);
    await http
      .get("/reports/" + branch + "?kind=low")
      .auth(token, auth)
      .expect(200);
  });

  it("keeps the customer ledger, licensing, credit limits, payments, aging and imports consistent", async () => {
    const http = request(app.getHttpServer());
    const auth = { type: "bearer" } as const;
    const token = await signup("customer");
    const tenantId = tenants.at(-1)!;
    const otherToken = await signup("outsider");
    const branch = (await http.get("/branches").auth(token, auth).expect(200)).body.branches[0].id;
    const url = "/customers/" + branch;
    const post = (body: object, status = 201, bearer = token) =>
      http.post(url).auth(bearer, auth).send(body).expect(status);
    const get = (path = "", bearer = token) => http.get(url + path).auth(bearer, auth);

    // Catalog + tax + stock so a real POS credit sale can be posted.
    for (const [key, name] of [
      ["manufacturer", item.manufacturer],
      ["category", item.category],
      ["taxCategory", item.taxCategory],
    ] as const) {
      await http
        .post("/catalog/references/" + key)
        .auth(token, auth)
        .send({ name })
        .expect(201);
    }
    const medicineId = (
      await http.post("/catalog/medicines").auth(token, auth).send(item).expect(201)
    ).body.id;
    const medicine = await db.withTenant(tenantId, (tx) =>
      tx.medicine.findUniqueOrThrow({ where: { id: medicineId } }),
    );
    await http
      .post("/catalog/rules")
      .auth(token, auth)
      .send({
        taxCategoryId: medicine.taxCategoryId,
        code: "SALES_TAX",
        buyerType: "ANY",
        rateBps: 1000,
        validFrom: "2020-01-01",
      })
      .expect(201);
    const supplierId = (
      await http
        .post("/purchasing/" + branch)
        .auth(token, auth)
        .send({
          action: "supplier",
          name: "Wholesale supplier",
          contact: "",
          ntn: "",
          strn: "",
          termsDays: 0,
        })
        .expect(201)
    ).body.id;
    await http
      .post("/purchasing/" + branch)
      .auth(token, auth)
      .send({
        action: "receive",
        supplierId,
        lines: [
          {
            medicineId,
            packs: 50,
            packSize: 10,
            packCostPaisa: "10",
            batchNo: "WHOLESALE",
            expiry: "2099-01-01",
            bonus: 0,
            mrpPaisa: "200",
            tpPaisa: "150",
          },
        ],
      })
      .expect(201);

    // Create a licensed wholesale pharmacy with a generous limit and 30-day terms.
    const details = {
      action: "save",
      name: "Care Pharmacy " + suffix,
      customerType: "PHARMACY",
      phone: "03001234567",
      ntn: "1234567-8",
      strn: "STRN-1",
      filerStatus: "UNREGISTERED",
      licenseNo: "LIC-" + suffix,
      licenseExpiry: "2099-12-31",
      creditLimit: "5000",
      creditDays: 30,
    };
    const customerId = (await post(details)).body.id;
    const pricing = "/pricing/" + branch;
    const price = (body: object) => http.post(pricing).auth(token, auth).send(body).expect(201);
    const { today: date } = (await http.get(pricing).auth(token, auth).expect(200)).body;
    const listId = (await price({ action: "list", name: "Trade", isDefault: true })).body.id;
    await price({
      action: "rate",
      listId,
      medicineId,
      effective: date,
      rate: "10.00",
      discountBps: 500,
    });
    await price({ action: "assign", listId, customerId, discountBps: 1000 });
    await price({
      action: "scheme",
      listId,
      medicineId,
      name: "10+1",
      buy: 10,
      bonus: 1,
      starts: date,
      ends: date,
      priority: 5,
    });
    const preview = { action: "preview", customerId, medicineId, date, quantity: 20 };
    const quote14 = (await price(preview)).body;
    expect(quote14).toMatchObject({ bonus: 2, units: 22, total: 18000, discount: 2000 });
    expect((await price(preview)).body.available).toBe(quote14.available);
    expect(quote14.cost).toBe(2200);
    expect(quote14.margin).toBe(15800);
    const hospital = (
      await post({
        ...details,
        name: "Test hospital",
        phone: "03001234568",
        licenseNo: "H-" + randomUUID(),
        customerType: "HOSPITAL",
      })
    ).body.id;
    const special = (
      await price({ action: "list", name: "Hospital", source: listId, isDefault: false })
    ).body.id;
    await price({ action: "assign", customerId: hospital, listId: special, discountBps: 0 });
    const second = { ...preview, customerId: hospital };
    expect((await price(second)).body).toMatchObject({ total: 19000, bonus: 0 });
    await price({
      action: "rate",
      listId: special,
      medicineId,
      effective: date,
      rate: "8",
      discountBps: 0,
    });
    await price({
      action: "rate",
      listId: special,
      medicineId,
      effective: "2098-01-01",
      rate: "9",
      discountBps: 0,
    });
    expect((await price(second)).body).toMatchObject({ total: 16000, bonus: 0 });
    expect((await price({ ...second, date: "2098-01-01" })).body.total).toBe(18000);
    const priorityScheme = (
      await price({
        action: "scheme",
        listId,
        medicineId,
        name: "Priority",
        buy: 20,
        bonus: 1,
        starts: date,
        ends: date,
        priority: 10,
      })
    ).body.id;
    expect((await price(preview)).body.bonus).toBe(1);
    await price({ action: "toggle", schemeId: priorityScheme, enabled: false });
    expect((await price(preview)).body.bonus).toBe(2);
    expect((await price({ ...preview, date: "2098-01-01" })).body.bonus).toBe(0);
    await http.get(pricing).auth(otherToken, auth).expect(403);
    expect(customerId).toBeTruthy();

    // The directory exposes licence, terms and zero outstanding.
    let list = (await get("?q=Care").expect(200)).body;
    expect(list.summary).toMatchObject({ total: 1, outstandingPaisa: 0, overdue: 0 });
    expect(list.customers[0]).toMatchObject({
      id: customerId,
      customerType: "PHARMACY",
      licenseNo: details.licenseNo,
      licenseExpiry: "2099-12-31",
      creditLimitPaisa: 500000,
      creditDays: 30,
      license: { state: "VALID" },
    });

    // First credit sale: quoted credit snapshot and checkout.
    const cart = {
      customerId,
      items: [{ medicineId, unit: "Strip", quantity: 1 }],
    };
    const quote = (
      await http
        .post("/pos/" + branch + "/quote")
        .auth(token, auth)
        .send(cart)
        .expect(201)
    ).body;
    expect(quote.credit).toMatchObject({
      customerId,
      outstandingPaisa: 0,
      canOverride: true,
      license: { state: "VALID" },
    });
    const sale = (
      await http
        .post("/pos/" + branch + "/checkout")
        .auth(token, auth)
        .send({ cart, requestId: randomUUID(), version: quote.version, payments: [] })
        .expect(201)
    ).body;
    const total = quote.totalPaisa as number;
    expect(total).toBeGreaterThan(0);

    // Ledger, invoice list and aging reconcile with the sale.
    const detailUrl = "/" + customerId;
    let detail = (await get(detailUrl).expect(200)).body;
    expect(detail.credit).toMatchObject({
      outstandingPaisa: total,
      openInvoiceCount: 1,
      blocked: false,
    });
    expect(detail.invoices).toMatchObject([{ id: sale.id, duePaisa: total, source: "SALE" }]);
    expect(detail.aging["0-30"]).toBe(total);
    expect(detail.entries.map((entry: { type: string }) => entry.type)).toEqual(
      expect.arrayContaining(["SALE"]),
    );
    expect(detail.sales[0]).toMatchObject({ id: sale.id, duePaisa: total });
    list = (await get("?q=Care").expect(200)).body;
    expect(list.summary.outstandingPaisa).toBe(total);

    const aging = (await get("/aging").expect(200)).body;
    expect(aging.customers.find((row: { id: string }) => row.id === customerId)).toMatchObject({
      totalPaisa: total,
      buckets: { "0-30": total, "31-60": 0, "61-90": 0, "90+": 0 },
    });

    // Payment is FIFO by default and idempotent per request id.
    const payment = {
      action: "pay",
      requestId: randomUUID(),
      customerId,
      method: "CASH",
      amount: "5",
    };
    const paid = (await post(payment)).body;
    expect((await post(payment)).body.id).toBe(paid.id);
    detail = (await get(detailUrl).expect(200)).body;
    expect(detail.credit.outstandingPaisa).toBe(total - 500);
    expect(detail.entries.map((entry: { type: string }) => entry.type)).toEqual(
      expect.arrayContaining(["PAYMENT"]),
    );
    await post({ ...payment, requestId: randomUUID(), amount: "999999" }, 400);
    await post({ ...payment, requestId: randomUUID(), amount: "0" }, 400);

    // Age the invoice past its terms: overdue shows in the list and blocks credit.
    await db.withTenant(tenantId, (tx) =>
      tx.sale.update({
        where: { id: sale.id },
        data: { createdAt: new Date(Date.now() - 40 * 86_400_000) },
      }),
    );
    detail = (await get(detailUrl).expect(200)).body;
    expect(detail.credit.overduePaisa).toBe(total - 500);
    expect(detail.credit.oldestOverdueDays).toBeGreaterThanOrEqual(40);
    list = (await get("?filter=overdue").expect(200)).body;
    expect(list.customers).toHaveLength(1);

    const overdueQuote = (
      await http
        .post("/pos/" + branch + "/quote")
        .auth(token, auth)
        .send(cart)
        .expect(201)
    ).body;
    expect(overdueQuote.credit.reasons.join(" ")).toMatch(/overdue/i);
    const blockedCredit = await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({
        cart,
        requestId: randomUUID(),
        version: overdueQuote.version,
        payments: [],
      })
      .expect(403);
    expect(blockedCredit.body.message).toMatch(/overdue/i);
    const overridden = await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({
        cart,
        requestId: randomUUID(),
        version: overdueQuote.version,
        payments: [],
        overrideCredit: true,
      })
      .expect(201);
    expect(overridden.body.id).toBeTruthy();

    // A tight limit blocks the next credit sale, and the override is audited.
    await post({ ...details, id: customerId, creditLimit: "1" });
    const limitQuote = (
      await http
        .post("/pos/" + branch + "/quote")
        .auth(token, auth)
        .send(cart)
        .expect(201)
    ).body;
    await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({ cart, requestId: randomUUID(), version: limitQuote.version, payments: [] })
      .expect(403);
    await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({
        cart,
        requestId: randomUUID(),
        version: limitQuote.version,
        payments: [],
        overrideCredit: true,
      })
      .expect(201);

    // Blocked accounts stop even fully paid sales; unblock restores them.
    await post({ action: "block", customerId });
    const paidQuote = (
      await http
        .post("/pos/" + branch + "/quote")
        .auth(token, auth)
        .send(cart)
        .expect(201)
    ).body;
    await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({
        cart,
        requestId: randomUUID(),
        version: paidQuote.version,
        payments: [{ method: "CASH", amountPaisa: paidQuote.totalPaisa }],
      })
      .expect(403);
    await post({ action: "unblock", customerId });

    // Expired licences stop sales until an authorised override is recorded.
    await post({ ...details, id: customerId, licenseExpiry: "2001-01-01", creditLimit: "5000" });
    const expiredQuote = (
      await http
        .post("/pos/" + branch + "/quote")
        .auth(token, auth)
        .send(cart)
        .expect(201)
    ).body;
    expect(expiredQuote.credit.license.state).toBe("EXPIRED");
    await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({
        cart,
        requestId: randomUUID(),
        version: expiredQuote.version,
        payments: [{ method: "CASH", amountPaisa: expiredQuote.totalPaisa }],
      })
      .expect(403);
    await http
      .post("/pos/" + branch + "/checkout")
      .auth(token, auth)
      .send({
        cart,
        requestId: randomUUID(),
        version: expiredQuote.version,
        payments: [{ method: "CASH", amountPaisa: expiredQuote.totalPaisa }],
        overrideCredit: true,
      })
      .expect(201);
    const audits = await db.withTenant(tenantId, (tx) =>
      tx.auditLog.count({ where: { action: "CREDIT_OVERRIDE" } }),
    );
    expect(audits).toBeGreaterThanOrEqual(3);

    // Licence reminders surface expired accounts.
    const reminders = (await get("/reminders?days=90").expect(200)).body;
    expect(reminders.expired.map((row: { id: string }) => row.id)).toContain(customerId);

    // Bulk import posts opening balances and rejects bad rows.
    const imported = await post({
      action: "import",
      rows: [
        {
          name: "Imported Clinic " + suffix,
          customerType: "CLINIC",
          phone: "03111234567",
          licenseNo: "IMP-" + suffix,
          licenseExpiry: "2099-01-01",
          creditLimit: "200",
          creditDays: "15",
          balance: "50",
        },
        {
          name: "Imported Clinic " + suffix,
          customerType: "CLINIC",
          phone: "03111234567",
          balance: "10",
        },
        {
          name: "Broken Row " + suffix,
          customerType: "CLINIC",
          licenseNo: "ONLY-NUMBER-" + suffix,
          balance: "10",
        },
      ],
    });
    expect(imported.body).toMatchObject({ created: 1, skipped: 2 });
    const firstPage = (await get("?q=" + suffix + "&pageSize=1").expect(200)).body;
    const secondPage = (await get("?q=" + suffix + "&pageSize=1&page=2").expect(200)).body;
    expect(firstPage).toMatchObject({ page: 1, pageSize: 1, total: 2 });
    expect(secondPage).toMatchObject({ page: 2, pageSize: 1, total: 2 });
    expect(secondPage.customers).toHaveLength(1);
    expect(secondPage.customers[0].id).not.toBe(firstPage.customers[0].id);
    await get("?pageSize=0").expect(400);
    const importedList = (await get("?q=Imported").expect(200)).body;
    const importedRow = importedList.customers.find((row: { name: string }) =>
      row.name.startsWith("Imported Clinic"),
    );
    expect(importedRow).toMatchObject({ outstandingPaisa: 5000, creditDays: 15 });
    await post({
      action: "pay",
      requestId: randomUUID(),
      customerId: importedRow.id,
      method: "BANK",
      amount: "50",
    });
    const settled = (await get("/" + importedRow.id).expect(200)).body;
    expect(settled.credit.outstandingPaisa).toBe(0);

    // Statement reconciles opening and closing balances.
    const statement = (await get("/" + customerId + "/statement?from=2000-01-01").expect(200)).body;
    expect(statement.openingPaisa).toBe(0);
    expect(statement.rows).toEqual(
      expect.arrayContaining([expect.objectContaining({ type: "SALE" })]),
    );
    expect(statement.closingPaisa).toBe(detail.credit.outstandingPaisa + total * 2);

    // A cashier may view customers but not change credit terms.
    const cashierEmail = "cashier-" + suffix + "@pharmix.test";
    const invited = await http
      .post("/tenant/members/invite")
      .auth(token, auth)
      .send({
        email: cashierEmail,
        fullName: "Counter Cashier",
        role: "CASHIER",
        branchIds: [branch],
      })
      .expect(201);
    const session = await request(app.getHttpServer())
      .post("/auth/accept-invite")
      .send({ token: invited.body.devToken, password: "Cashier#2026" })
      .expect(200);
    const cashierToken = session.body.accessToken as string;
    await http.get(pricing).auth(cashierToken, auth).expect(403);
    await get("").auth(cashierToken, auth).expect(200);
    await post(details, 403, cashierToken);

    // Another tenant cannot reach this branch or its customers.
    await get("").auth(otherToken, auth).expect(403);

    const wholesale = "/wholesale/" + branch;
    const billCustomer = {
      ...details,
      name: "Wholesale invoice test",
      phone: "03001234569",
      licenseNo: "WS-" + suffix,
      creditLimit: "1",
    };
    const buyerId = (await post(billCustomer)).body.id;
    const extraIds = Array.from({ length: 49 }, () => randomUUID());
    await db.withTenant(tenantId, async (tx) => {
      await tx.medicine.createMany({
        data: extraIds.map((id, i) => ({
          ...medicine,
          id,
          brand: "Wholesale product " + (i + 2),
          barcode: null,
          globalId: null,
        })),
      });
      await tx.medicineUnit.createMany({
        data: extraIds.flatMap((medicineId) => [
          { tenantId, medicineId, name: "Box", factor: 100 },
          { tenantId, medicineId, name: "Carton", factor: 200 },
        ]),
      });
      await tx.priceListItem.createMany({
        data: extraIds.map((medicineId) => ({
          tenantId,
          listId,
          medicineId,
          effective: new Date(date),
          rate: 1000n,
          discountBps: 500,
        })),
      });
    });
    await http
      .post("/purchasing/" + branch)
      .auth(token, auth)
      .send({
        action: "receive",
        supplierId,
        lines: extraIds.map((medicineId) => ({
          medicineId,
          packs: 30,
          packSize: 10,
          packCostPaisa: "10",
          batchNo: "WS50",
          expiry: "2099-01-01",
          bonus: 0,
          mrpPaisa: "200",
          tpPaisa: "150",
        })),
      })
      .expect(201);
    const invoice = {
      customerId: buyerId,
      items: [
        { medicineId, unit: "Box", quantity: 1, warranty: true },
        ...extraIds.map((medicineId, i) => ({
          medicineId,
          unit: i === 0 ? "Carton" : "Box",
          quantity: 1,
        })),
      ],
    };
    const wholesaleOptions = (await http.get(wholesale).auth(token, auth).expect(200)).body;
    expect(
      wholesaleOptions.medicines.find((medicine: { id: string }) => medicine.id === medicineId)
        .units,
    ).toEqual([{ name: "Box", factor: 100 }]);
    const stripInvoice = {
      customerId: buyerId,
      items: [{ medicineId, unit: "Strip", quantity: 1 }],
    };
    const stripPreview = (
      await http
        .post(wholesale + "/quote")
        .auth(token, auth)
        .send(stripInvoice)
        .expect(201)
    ).body;
    expect(stripPreview).toMatchObject({
      version: null,
      lines: [],
      issues: [{ medicineId, message: "Wholesale invoices require Box or Carton units." }],
    });
    const quoteResponse = await http
      .post(wholesale + "/quote")
      .auth(token, auth)
      .send(invoice)
      .expect(201);
    const wholesaleQuote = quoteResponse.body;
    expect(wholesaleQuote.lines).toHaveLength(50);
    expect(wholesaleQuote.lines[0]).toMatchObject({
      paidUnits: 100,
      bonus: 10,
      discount: 5000,
      total: 95000,
    });
    expect(wholesaleQuote.lines[1]).toMatchObject({ paidUnits: 200, bonus: 0, total: 190000 });
    expect(wholesaleQuote.document).toMatchObject({
      number: null,
      customerName: billCustomer.name,
      itemCount: 50,
      previousBalancePaisa: 0,
      totalPaisa: 4845000,
    });
    expect(wholesaleQuote.document.lines.slice(0, 2)).toMatchObject([
      { batchNo: "WHOLESALE", packRatePaisa: 100000, paidUnits: 100, warranty: true },
      { batchNo: "WS50", packRatePaisa: 200000, paidUnits: 200, warranty: false },
    ]);
    const quoteWithoutWarranty = (
      await http
        .post(wholesale + "/quote")
        .auth(token, auth)
        .send({
          ...invoice,
          items: invoice.items.map(({ medicineId, unit, quantity }) => ({
            medicineId,
            unit,
            quantity,
          })),
        })
        .expect(201)
    ).body;
    expect(quoteWithoutWarranty.version).toBe(wholesaleQuote.version);
    const saveBody = {
      invoice,
      version: quoteWithoutWarranty.version,
      requestId: randomUUID(),
      payment: "CREDIT",
      details: {
        customerAddress: "Test Market",
        sellerLicence: "TEST-LICENCE",
        remarks: "Deliver tomorrow",
        warrantyTerms: "Fixture warranty terms.",
      },
    };
    const saveInvoice = (body: object) =>
      http
        .post(wholesale + "/checkout")
        .auth(token, auth)
        .send(body);
    await saveInvoice({ ...saveBody, invoice: stripInvoice }).expect(400);
    await saveInvoice(saveBody).expect(403);
    await post({
      ...billCustomer,
      id: buyerId,
      creditLimit: "100000",
      licenseExpiry: "2000-01-01",
    });
    await saveInvoice({ ...saveBody, payment: "CASH" }).expect(403);
    await post({ ...billCustomer, id: buyerId, creditLimit: "100000" });
    const profit = async () =>
      (
        await http
          .get("/reports/" + branch + "?kind=profit&from=" + date + "&to=" + date)
          .auth(token, auth)
          .expect(200)
      ).body.rows[0];
    const priorProfit = await profit();
    // A competing checkout may hold a batch lock beyond the default transaction lifetime.
    let signalBatchLocked!: () => void;
    const batchLocked = new Promise<void>((resolve) => {
      signalBatchLocked = resolve;
    });
    const holdBatch = db.withTenant(
      tenantId,
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM stock_batches WHERE branch_id=${branch}::uuid AND batch_no='WS50' FOR UPDATE`;
        signalBatchLocked();
        await tx.$executeRaw`SELECT pg_sleep(6)`;
      },
      { timeout: 12000 },
    );
    await Promise.race([batchLocked, holdBatch]);
    const [response] = await Promise.all([saveInvoice(saveBody).expect(201), holdBatch]);
    const committed = response.body;
    expect(committed.number).toContain("WSALE");
    expect(committed.totalPaisa).toBe(4845000);
    expect((await saveInvoice(saveBody).expect(201)).body.id).toBe(committed.id);
    const documentRoute = wholesale + "/invoices/" + committed.id;
    const printDocument = (await http.get(documentRoute).auth(token, auth).expect(200)).body;
    expect(printDocument).toMatchObject({
      number: committed.number,
      issuedBy: "Customer Owner",
      details: saveBody.details,
      totalPaisa: committed.totalPaisa,
      previousBalancePaisa: 0,
      paidAtIssuePaisa: 0,
    });
    expect(printDocument.lines.filter((line: { warranty: boolean }) => line.warranty)).toHaveLength(
      1,
    );
    await http.get(documentRoute).auth(otherToken, auth).expect(403);
    const stored = await db.withTenant(tenantId, async (tx) => ({
      lines: await tx.saleItem.findMany({ where: { saleId: committed.id } }),
      moves: await tx.stockMovement.findMany({ where: { documentId: committed.id } }),
      ledger: await tx.ledgerEntry.findMany({
        where: { documentId: committed.id, partyId: buyerId },
      }),
      carton: await tx.stockBatch.findFirstOrThrow({
        where: { medicineId: extraIds[0], branchId: branch },
      }),
    }));
    expect(stored.lines).toHaveLength(50);
    expect(stored.lines.reduce((sum, line) => sum + line.costTotalPaisa, 0n)).toBe(511000n);
    expect(stored.moves.filter((move) => move.type === "SALE")).toHaveLength(50);
    expect(stored.moves.filter((move) => move.type === "SALE_BONUS")).toMatchObject([
      { quantity: 10 },
    ]);
    expect(stored.ledger).toMatchObject([{ type: "SALE", debitPaisa: 4845000n }]);
    expect(stored.carton.quantity).toBe(100);
    const nextProfit = await profit();
    expect(nextProfit.costPaisa - priorProfit.costPaisa).toBe(511000);
    expect(nextProfit.profitPaisa - priorProfit.profitPaisa).toBe(4334000);
    await http.get(wholesale).auth(otherToken, auth).expect(403);

    const returnedLine = stored.lines.find((line) => line.medicineId === medicineId)!;
    const returnBody = {
      requestId: randomUUID(),
      saleId: committed.id,
      saleItemId: returnedLine.id,
      quantity: 100,
      reason: "DAMAGED",
      method: "CASH",
    };
    const recordReturn = (body: object) =>
      http
        .post(wholesale + "/returns")
        .auth(token, auth)
        .send(body);
    const note = (await recordReturn(returnBody).expect(201)).body;
    expect(note).toMatchObject({ amountPaisa: 95000, refundPaisa: 0 });
    expect((await recordReturn(returnBody).expect(201)).body.id).toBe(note.id);
    await recordReturn({ ...returnBody, requestId: randomUUID(), quantity: 1 }).expect(400);
    const claim = (body: object, bearer = token) =>
      http
        .post(wholesale + "/claims")
        .auth(bearer, auth)
        .send(body);
    const claimBody = { action: "create", returnId: note.id, amount: "10.00" };
    await claim(claimBody, cashierToken).expect(403);
    const claimId = (await claim(claimBody).expect(201)).body.id;
    expect((await claim(claimBody).expect(201)).body.id).toBe(claimId);
    const settlement = { action: "settle", claimId, amount: "8.00", reference: "SUP-CN-1" };
    await claim(settlement).expect(409);
    await claim({ action: "approve", claimId }).expect(201);
    await claim(settlement).expect(201);
    await claim({ ...settlement, amount: "7.00" }).expect(409);
    const claims = (
      await http
        .get(wholesale + "/returns")
        .auth(token, auth)
        .expect(200)
    ).body;
    expect(claims.returns[0]).toMatchObject({
      number: note.number,
      sale: { number: committed.number },
      expiryClaim: {
        id: claimId,
        status: "SETTLED",
        supplier: { name: "Wholesale supplier" },
        settledPaisa: 800,
        settlementReference: "SUP-CN-1",
      },
    });
    const reconciled = await db.withTenant(tenantId, async (tx) => ({
      credit: await tx.ledgerEntry.findFirst({
        where: { documentId: note.id, type: "CREDIT_NOTE" },
      }),
      restocks: await tx.stockMovement.count({ where: { documentId: note.id } }),
      sale: await tx.sale.findUniqueOrThrow({ where: { id: committed.id } }),
    }));
    expect(reconciled.credit?.creditPaisa).toBe(95000n);
    expect(reconciled.restocks).toBe(0);
    expect(reconciled.sale.returnedPaisa).toBe(95000n);
    const afterReturn = await profit();
    expect(afterReturn.profitPaisa - nextProfit.profitPaisa).toBe(-95000);
    expect(afterReturn.costPaisa).toBe(nextProfit.costPaisa);
    expect((await http.get(documentRoute).auth(token, auth).expect(200)).body).toEqual(
      printDocument,
    );

    const stockPricedMedicine = extraIds[0]!;
    await db.withTenant(tenantId, (tx) =>
      tx.priceListItem.deleteMany({ where: { listId, medicineId: stockPricedMedicine } }),
    );
    await http
      .post("/purchasing/" + branch)
      .auth(token, auth)
      .send({
        action: "receive",
        supplierId,
        lines: [
          { batchNo: "TRADE-1", expiry: "2097-01-01", packSize: 30, tpPaisa: "100.00" },
          { batchNo: "TRADE-2", expiry: "2098-01-01", packSize: 40, tpPaisa: "50.01" },
        ].map((batch) => ({
          ...batch,
          medicineId: stockPricedMedicine,
          packs: 3,
          packCostPaisa: "10",
          bonus: 0,
          mrpPaisa: "200",
        })),
      })
      .expect(201);
    const stockInvoice = {
      customerId: buyerId,
      items: [{ medicineId: stockPricedMedicine, unit: "Carton", quantity: 1 }],
    };
    const quoteStock = () =>
      http
        .post(wholesale + "/quote")
        .auth(token, auth)
        .send(stockInvoice);
    const stockQuote = (await quoteStock().expect(201)).body;
    expect(stockQuote).toMatchObject({
      subtotalPaisa: 43753,
      totalPaisa: 43753,
      lines: [{ list: "Stock trade price", packRatePaisa: null, paidUnits: 200 }],
      document: {
        lines: [
          { batchNo: "TRADE-1", paidUnits: 90, packRatePaisa: 66667, totalPaisa: 30000 },
          { batchNo: "TRADE-2", paidUnits: 110, packRatePaisa: 25005, totalPaisa: 13753 },
        ],
      },
    });
    await db.withTenant(tenantId, (tx) =>
      tx.priceList.update({ where: { id: listId }, data: { isDefault: false } }),
    );
    const noListQuote = (await quoteStock().expect(201)).body;
    expect(noListQuote.totalPaisa).toBe(43753);
    const stockSale = (
      await saveInvoice({
        invoice: stockInvoice,
        version: noListQuote.version,
        requestId: randomUUID(),
        payment: "CASH",
      }).expect(201)
    ).body;
    expect(stockSale.totalPaisa).toBe(43753);
    const stockPrint = (
      await http
        .get(wholesale + "/invoices/" + stockSale.id)
        .auth(token, auth)
        .expect(200)
    ).body;
    expect(stockPrint.lines).toEqual(stockQuote.document.lines);

    await db.withTenant(tenantId, (tx) =>
      tx.priceList.update({ where: { id: listId }, data: { isDefault: true } }),
    );
    const readyMedicine = extraIds[1]!;
    const mixedInvoice = {
      customerId: buyerId,
      items: [
        { medicineId: stockPricedMedicine, unit: "Carton", quantity: 2 },
        { medicineId: readyMedicine, unit: "Box", quantity: 1 },
      ],
    };
    const mixedQuote = (
      await http
        .post(wholesale + "/quote")
        .auth(token, auth)
        .send(mixedInvoice)
        .expect(201)
    ).body;
    expect(mixedQuote).toMatchObject({
      version: null,
      document: null,
      subtotalPaisa: 100000,
      discountPaisa: 5000,
      totalPaisa: 95000,
      issues: [
        {
          medicineId: stockPricedMedicine,
          message: "Full carton available: 0. Requested: 2.",
        },
      ],
      lines: [
        {
          medicineId: readyMedicine,
          packRatePaisa: 100000,
          discount: 5000,
          bonus: 0,
          total: 95000,
        },
      ],
    });
    await saveInvoice({
      invoice: mixedInvoice,
      version: noListQuote.version,
      requestId: randomUUID(),
      payment: "CASH",
    }).expect(400);
  });
});
