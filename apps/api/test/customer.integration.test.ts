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

async function signup(prefix: string) {
  const slug = prefix + "-" + randomUUID().slice(0, 8);
  const response = await request(app.getHttpServer())
    .post("/auth/signup")
    .send({
      businessName: slug,
      businessType: "BOTH",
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
  it("keeps the customer ledger, licensing, credit limits, payments, aging and imports consistent", async () => {
    const http = request(app.getHttpServer());
    const auth = { type: "bearer" } as const;
    const token = await signup("customer");
    const otherToken = await signup("outsider");
    const tenantId = tenants[0];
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
        { medicineId, unit: "Strip", quantity: 1 },
        ...extraIds.map((medicineId, i) => ({
          medicineId,
          unit: i === 0 ? "Carton" : "Box",
          quantity: 1,
        })),
      ],
    };
    const quoteResponse = await http
      .post(wholesale + "/quote")
      .auth(token, auth)
      .send(invoice)
      .expect(201);
    const wholesaleQuote = quoteResponse.body;
    expect(wholesaleQuote.lines).toHaveLength(50);
    expect(wholesaleQuote.lines[0]).toMatchObject({
      paidUnits: 10,
      bonus: 1,
      discount: 500,
      total: 9500,
    });
    expect(wholesaleQuote.lines[1]).toMatchObject({ paidUnits: 200, bonus: 0, total: 190000 });
    const saveBody = {
      invoice,
      version: wholesaleQuote.version,
      requestId: randomUUID(),
      payment: "CREDIT",
    };
    const saveInvoice = (body: object) =>
      http
        .post(wholesale + "/checkout")
        .auth(token, auth)
        .send(body);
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
    const committed = (await saveInvoice(saveBody).expect(201)).body;
    expect(committed.number).toContain("WSALE");
    expect(committed.totalPaisa).toBe(4759500);
    expect((await saveInvoice(saveBody).expect(201)).body.id).toBe(committed.id);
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
    expect(stored.lines.reduce((sum, line) => sum + line.costTotalPaisa, 0n)).toBe(501100n);
    expect(stored.moves.filter((move) => move.type === "SALE")).toHaveLength(50);
    expect(stored.moves.filter((move) => move.type === "SALE_BONUS")).toMatchObject([
      { quantity: 1 },
    ]);
    expect(stored.ledger).toMatchObject([{ type: "SALE", debitPaisa: 4759500n }]);
    expect(stored.carton.quantity).toBe(100);
    const nextProfit = await profit();
    expect(nextProfit.costPaisa - priorProfit.costPaisa).toBe(501100);
    expect(nextProfit.profitPaisa - priorProfit.profitPaisa).toBe(4258400);
    await http.get(wholesale).auth(otherToken, auth).expect(403);

    const returnedLine = stored.lines.find((line) => line.medicineId === medicineId)!;
    const returnBody = {
      requestId: randomUUID(),
      saleId: committed.id,
      saleItemId: returnedLine.id,
      quantity: 10,
      reason: "DAMAGED",
      method: "CASH",
    };
    const recordReturn = (body: object) =>
      http
        .post(wholesale + "/returns")
        .auth(token, auth)
        .send(body);
    const note = (await recordReturn(returnBody).expect(201)).body;
    expect(note).toMatchObject({ amountPaisa: 9500, refundPaisa: 0 });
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
    expect(reconciled.credit?.creditPaisa).toBe(9500n);
    expect(reconciled.restocks).toBe(0);
    expect(reconciled.sale.returnedPaisa).toBe(9500n);
    const afterReturn = await profit();
    expect(afterReturn.profitPaisa - nextProfit.profitPaisa).toBe(-9500);
    expect(afterReturn.costPaisa).toBe(nextProfit.costPaisa);
  });
});
