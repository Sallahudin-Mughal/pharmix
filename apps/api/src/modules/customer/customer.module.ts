import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Module,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { Prisma, type UserRole } from "@prisma/client";
import { sumPaisa, toJsonSafe, toPaisa } from "@pharmix/shared";
import { randomUUID } from "node:crypto";
import { z } from "zod";

import { PricingController } from "./pricing";
import { AuditService } from "../../common/audit/audit.service";
import { RequirePermissions } from "../../common/auth/decorators";
import { PermissionsService } from "../../common/auth/permissions.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { id, issues, parse } from "../catalog/schema";
import {
  agingBuckets,
  creditSnapshot,
  daysBetween,
  licenseState,
  openInvoices,
  saleDue,
} from "./credit";

const text = z.string().trim().max(120);
const customerType = z.enum(["RETAIL", "PHARMACY", "CLINIC", "HOSPITAL", "DISTRIBUTOR"]);
const filerStatus = z.enum(["UNREGISTERED", "FILER", "NON_FILER"]);
const method = z.enum(["CASH", "CARD", "WALLET", "BANK", "CHEQUE"]);
const rupees = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, "Use rupees with up to two decimals")
  .transform((value) => toPaisa(value));
const optionalRupees = z
  .union([z.literal(""), rupees])
  .transform((value) => (value === "" ? null : value));
const optionalDate = z
  .union([z.literal(""), z.string().date()])
  .transform((value) => (value === "" ? null : new Date(value)));
const optionalDays = z
  .union([z.literal(""), z.coerce.number().int().min(0).max(3650)])
  .transform((value) => (value === "" ? null : value));

const party = z.object({
  name: text.min(1),
  customerType: customerType.default("RETAIL"),
  phone: z.string().trim().max(40).default(""),
  ntn: text.default(""),
  strn: text.default(""),
  filerStatus: filerStatus.default("UNREGISTERED"),
  licenseNo: text.default(""),
  licenseExpiry: optionalDate.nullish(),
  creditLimit: optionalRupees.nullish(),
  creditDays: optionalDays.nullish(),
});
const save = party.extend({ action: z.literal("save"), id: id.optional() }).strict();
const payment = z
  .object({
    action: z.literal("pay"),
    requestId: id,
    customerId: id,
    saleId: id.optional(),
    method,
    amount: rupees.refine((value) => value > 0n, "Enter a positive amount"),
  })
  .strict();
const importRow = z
  .object({
    name: text.min(1),
    customerType: customerType.default("RETAIL"),
    phone: z.string().trim().max(40).default(""),
    ntn: text.default(""),
    strn: text.default(""),
    filerStatus: filerStatus.default("UNREGISTERED"),
    licenseNo: text.default(""),
    licenseExpiry: z.string().trim().max(20).default(""),
    creditLimit: z.string().trim().max(20).default(""),
    creditDays: z.string().trim().max(10).default(""),
    balance: z.string().trim().max(20).default(""),
  })
  .strict();
const command = z.discriminatedUnion("action", [
  save,
  z.object({ action: z.literal("block"), customerId: id }).strict(),
  z.object({ action: z.literal("unblock"), customerId: id }).strict(),
  payment,
  z.object({ action: z.literal("import"), rows: z.array(z.unknown()).min(1).max(1000) }).strict(),
]);
const listQuery = z
  .object({
    page: z.coerce.number().int().positive().default(1),
    pageSize: z.coerce.number().int().min(1).max(500).default(500),
    q: z.string().trim().max(120).default(""),
    type: customerType.optional(),
    filter: z
      .enum(["all", "blocked", "over_limit", "overdue", "license_expiring", "license_expired"])
      .default("all"),
  })
  .strict();
const dateRange = z.object({
  from: z.string().date().optional(),
  to: z.string().date().optional(),
});

type Tx = Prisma.TransactionClient;
type ServiceScope = { tenantId: string; branchId: string; userId: string; role: UserRole };
const seeAllBranches: UserRole[] = ["OWNER", "MANAGER", "SUPER_ADMIN"];
const dayMs = 86_400_000;
const saleStatus = (net: bigint, paid: bigint) =>
  net === paid ? "PAID" : paid > 0n ? "PARTIAL" : "UNPAID";

async function lockKey(tx: Tx, key: string) {
  await tx.$queryRaw(Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${key},0))::text`);
}

function normalise(data: z.output<typeof party>) {
  const licenseNo = data.licenseNo || null;
  const licenseExpiry = data.licenseExpiry ?? null;
  if ((licenseNo === null) !== (licenseExpiry === null))
    throw new BadRequestException("Enter both the drug licence number and its expiry date");
  const phone = data.phone.replace(/[\s-]/g, "");
  return {
    name: data.name,
    customerType: data.customerType,
    phone,
    ntn: data.ntn,
    strn: data.strn,
    filerStatus: data.filerStatus,
    licenseNo,
    licenseExpiry,
    creditLimitPaisa: data.creditLimit ?? null,
    creditDays: data.creditDays ?? null,
  };
}

async function assertPhoneFree(tx: Tx, tenantId: string, phone: string, id?: string) {
  const value = phone.trim();
  if (!value) return;
  const found = await tx.customer.findFirst({
    where: { tenantId, phone: value, ...(id ? { id: { not: id } } : {}) },
    select: { id: true },
  });
  if (found) throw new ConflictException("This phone number already has a customer account");
}

function openingInvoices(
  customer: { id: string; name: string },
  sales: {
    id: string;
    number: string;
    createdAt: Date;
    totalPaisa: bigint;
    returnedPaisa: bigint;
    paidPaisa: bigint | null;
    status: string;
  }[],
  opening: { id: string; duePaisa: bigint; days: number } | null,
  now = Date.now(),
) {
  const invoices: {
    id: string;
    number: string;
    createdAt: Date;
    totalPaisa: bigint;
    returnedPaisa: bigint;
    paidPaisa: bigint | null;
    duePaisa: bigint;
    days: number;
    status: string;
    source: "SALE" | "OPENING";
  }[] = sales
    .map((sale) => ({
      ...sale,
      duePaisa: saleDue(sale),
      days: daysBetween(sale.createdAt, now),
      source: "SALE" as const,
    }))
    .filter((sale) => sale.duePaisa > 0n);
  if (opening)
    invoices.push({
      id: opening.id,
      number: "Opening balance",
      createdAt: new Date(now - opening.days * dayMs),
      totalPaisa: opening.duePaisa,
      returnedPaisa: 0n,
      paidPaisa: 0n,
      duePaisa: opening.duePaisa,
      days: opening.days,
      status: "UNPAID",
      source: "OPENING" as const,
    });
  return invoices.sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
}

async function openingState(tx: Tx, scope: { tenantId: string; branchId: string }, ids: string[]) {
  if (!ids.length) return { rows: [], allocations: [] };
  const rows = await tx.ledgerEntry.findMany({
    where: {
      tenantId: scope.tenantId,
      branchId: scope.branchId,
      partyType: "CUSTOMER",
      partyId: { in: ids },
      type: "OPENING",
    },
    select: {
      partyId: true,
      documentId: true,
      createdAt: true,
      debitPaisa: true,
      creditPaisa: true,
    },
  });
  const allocations = rows.length
    ? await tx.paymentAllocation.groupBy({
        by: ["documentId"],
        where: { tenantId: scope.tenantId, documentId: { in: rows.map((row) => row.documentId) } },
        _sum: { amountPaisa: true },
      })
    : [];
  return { rows, allocations };
}

@Controller("customers/:branch")
@RequirePermissions("customer.view")
class CustomersController {
  constructor(
    private readonly db: PrismaService,
    private readonly context: TenantContext,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
  ) {}

  private run<T>(branch: string, work: (tx: Tx, scope: ServiceScope) => Promise<T>) {
    const auth = this.context.require();
    const branchId = parse(id, branch);
    return this.db.withTenant(auth.tenantId, async (tx) => {
      const location = await tx.branch.findFirst({
        where: {
          id: branchId,
          isActive: true,
          userAccess: seeAllBranches.includes(auth.role)
            ? undefined
            : { some: { userId: auth.userId } },
        },
        select: { id: true },
      });
      if (!location) throw new ForbiddenException("Branch unavailable");
      return toJsonSafe(
        await work(tx, {
          tenantId: auth.tenantId,
          branchId,
          userId: auth.userId,
          role: auth.role,
        }),
      );
    });
  }

  @Get()
  list(@Param("branch") branch: string, @Query() input: unknown) {
    const query = parse(listQuery, input);
    return this.run(branch, async (tx, scope) => {
      const customers = await tx.customer.findMany({
        where: {
          customerType: query.type,
          OR: query.q
            ? [
                { name: { contains: query.q, mode: "insensitive" } },
                { phone: { contains: query.q, mode: "insensitive" } },
                { ntn: { contains: query.q, mode: "insensitive" } },
                { strn: { contains: query.q, mode: "insensitive" } },
                { licenseNo: { contains: query.q, mode: "insensitive" } },
              ]
            : undefined,
        },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      });
      const ids = customers.map((customer) => customer.id);
      const now = Date.now();
      const [ledger, openSales, activity, openings] = await Promise.all([
        ids.length
          ? tx.ledgerEntry.groupBy({
              by: ["partyId"],
              where: {
                tenantId: scope.tenantId,
                branchId: scope.branchId,
                partyType: "CUSTOMER",
                partyId: { in: ids },
              },
              _sum: { debitPaisa: true, creditPaisa: true },
            })
          : [],
        ids.length
          ? tx.sale.findMany({
              where: { branchId: scope.branchId, customerId: { in: ids }, status: { not: "PAID" } },
              select: {
                id: true,
                customerId: true,
                number: true,
                createdAt: true,
                totalPaisa: true,
                returnedPaisa: true,
                paidPaisa: true,
                status: true,
              },
            })
          : [],
        ids.length
          ? tx.sale.groupBy({
              by: ["customerId"],
              where: { branchId: scope.branchId, customerId: { in: ids } },
              _count: { _all: true },
              _max: { createdAt: true },
            })
          : [],
        openingState(tx, scope, ids),
      ]);
      const openingById = new Map(
        openings.rows.map((row) => [
          row.partyId,
          {
            id: row.documentId,
            duePaisa:
              row.debitPaisa +
              row.creditPaisa -
              (openings.allocations.find((allocation) => allocation.documentId === row.documentId)
                ?._sum.amountPaisa ?? 0n),
            days: daysBetween(row.createdAt, now),
          },
        ]),
      );
      const rows = customers.map((customer) => {
        const sums = ledger.find((row) => row.partyId === customer.id)?._sum;
        const outstandingPaisa = (sums?.debitPaisa ?? 0n) - (sums?.creditPaisa ?? 0n);
        const invoices = openingInvoices(
          customer,
          openSales.filter((sale) => sale.customerId === customer.id),
          openingById.get(customer.id) ?? null,
          now,
        );
        const overdue = invoices.filter(
          (invoice) => customer.creditDays !== null && invoice.days > customer.creditDays,
        );
        const overduePaisa = sumPaisa(overdue.map((invoice) => invoice.duePaisa));
        const oldestOverdueDays = overdue.reduce(
          (days, invoice) => Math.max(days, invoice.days),
          0,
        );
        const licence = licenseState(customer.licenseExpiry, new Date(now));
        const activityRow = activity.find((row) => row.customerId === customer.id);
        return {
          ...customer,
          licenseExpiry: customer.licenseExpiry
            ? customer.licenseExpiry.toISOString().slice(0, 10)
            : null,
          outstandingPaisa,
          overduePaisa,
          oldestOverdueDays,
          openInvoiceCount: invoices.length,
          license: licence,
          saleCount: activityRow?._count._all ?? 0,
          lastSaleAt: activityRow?._max.createdAt ?? null,
        };
      });
      const summary = {
        total: rows.length,
        blocked: rows.filter((row) => row.blocked).length,
        overLimit: rows.filter(
          (row) => row.creditLimitPaisa !== null && row.outstandingPaisa > row.creditLimitPaisa,
        ).length,
        overdue: rows.filter((row) => row.overduePaisa > 0n).length,
        licenseExpiring: rows.filter((row) => row.license.state === "EXPIRING").length,
        licenseExpired: rows.filter((row) => row.license.state === "EXPIRED").length,
        outstandingPaisa: sumPaisa(rows.map((row) => row.outstandingPaisa)),
        overduePaisa: sumPaisa(rows.map((row) => row.overduePaisa)),
      };
      const filtered = rows.filter((row) => {
        if (query.filter === "blocked") return row.blocked;
        if (query.filter === "over_limit")
          return row.creditLimitPaisa !== null && row.outstandingPaisa > row.creditLimitPaisa;
        if (query.filter === "overdue") return row.overduePaisa > 0n;
        if (query.filter === "license_expiring") return row.license.state === "EXPIRING";
        if (query.filter === "license_expired") return row.license.state === "EXPIRED";
        return true;
      });
      const page = Math.min(query.page, Math.max(1, Math.ceil(filtered.length / query.pageSize)));
      const start = (page - 1) * query.pageSize;
      return {
        page,
        pageSize: query.pageSize,
        total: filtered.length,
        customers: filtered.slice(start, start + query.pageSize),
        types: await tx.customerType.findMany({ orderBy: { code: "asc" } }),
        summary,
      };
    });
  }

  @Get("aging")
  aging(@Param("branch") branch: string) {
    return this.run(branch, async (tx, scope) => {
      const now = Date.now();
      const customers = await tx.customer.findMany({
        orderBy: { name: "asc" },
        select: { id: true, name: true, phone: true, customerType: true, creditDays: true },
      });
      const ids = customers.map((customer) => customer.id);
      const [sales, openings] = await Promise.all([
        ids.length
          ? tx.sale.findMany({
              where: { branchId: scope.branchId, customerId: { in: ids }, status: { not: "PAID" } },
              select: {
                id: true,
                customerId: true,
                number: true,
                createdAt: true,
                totalPaisa: true,
                returnedPaisa: true,
                paidPaisa: true,
                status: true,
              },
            })
          : [],
        openingState(tx, scope, ids),
      ]);
      const openingById = new Map(
        openings.rows.map((row) => [
          row.partyId,
          {
            id: row.documentId,
            duePaisa:
              row.debitPaisa +
              row.creditPaisa -
              (openings.allocations.find((allocation) => allocation.documentId === row.documentId)
                ?._sum.amountPaisa ?? 0n),
            days: daysBetween(row.createdAt, now),
          },
        ]),
      );
      const rows = customers
        .map((customer) => {
          const invoices = openingInvoices(
            customer,
            sales.filter((sale) => sale.customerId === customer.id),
            openingById.get(customer.id) ?? null,
            now,
          );
          const buckets = agingBuckets(invoices);
          return {
            ...customer,
            buckets,
            totalPaisa: sumPaisa(Object.values(buckets)),
            openInvoiceCount: invoices.length,
          };
        })
        .filter((row) => row.totalPaisa > 0n)
        .sort((a, b) => {
          const late = b.buckets["90+"] - a.buckets["90+"];
          return late !== 0n ? Number(late) : Number(b.totalPaisa - a.totalPaisa);
        });
      const totals = rows.reduce(
        (total, row) => ({
          "0-30": total["0-30"] + row.buckets["0-30"],
          "31-60": total["31-60"] + row.buckets["31-60"],
          "61-90": total["61-90"] + row.buckets["61-90"],
          "90+": total["90+"] + row.buckets["90+"],
        }),
        { "0-30": 0n, "31-60": 0n, "61-90": 0n, "90+": 0n },
      );
      return { customers: rows, totals, generatedAt: new Date() };
    });
  }

  @Get("reminders")
  reminders(@Param("branch") branch: string, @Query("days") raw?: string) {
    const days = parse(z.coerce.number().int().min(0).max(365).default(60), raw ?? 60);
    return this.run(branch, async (tx, scope) => {
      const until = new Date(Date.now() + days * dayMs);
      const customers = await tx.customer.findMany({
        where: { licenseExpiry: { not: null, lte: until } },
        orderBy: [{ licenseExpiry: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          phone: true,
          customerType: true,
          licenseNo: true,
          licenseExpiry: true,
          blocked: true,
        },
      });
      const now = new Date();
      const rows = customers.map((customer) => ({
        ...customer,
        licenseExpiry: customer.licenseExpiry
          ? customer.licenseExpiry.toISOString().slice(0, 10)
          : null,
        license: licenseState(customer.licenseExpiry, now),
        outstandingPaisa: 0n,
      }));
      const balances = await tx.ledgerEntry.groupBy({
        by: ["partyId"],
        where: {
          tenantId: scope.tenantId,
          branchId: scope.branchId,
          partyType: "CUSTOMER",
          partyId: { in: rows.map((row) => row.id) },
        },
        _sum: { debitPaisa: true, creditPaisa: true },
      });
      for (const row of rows) {
        const sums = balances.find((balance) => balance.partyId === row.id)?._sum;
        row.outstandingPaisa = (sums?.debitPaisa ?? 0n) - (sums?.creditPaisa ?? 0n);
      }
      return {
        days,
        expired: rows.filter((row) => row.license.state === "EXPIRED"),
        expiring: rows.filter(
          (row) => row.license.state === "EXPIRING" || row.license.state === "VALID",
        ),
      };
    });
  }

  @Get(":customer/statement")
  statement(
    @Param("branch") branch: string,
    @Param("customer") key: string,
    @Query() input: unknown,
  ) {
    const customerId = parse(id, key);
    const { from, to } = parse(dateRange, input);
    return this.run(branch, async (tx, scope) => {
      const customer = await tx.customer.findFirst({ where: { id: customerId } });
      if (!customer) throw new NotFoundException("Customer unavailable");
      const start = from ? new Date(from + "T00:00:00+05:00") : null;
      const end = to ? new Date(new Date(to + "T00:00:00+05:00").getTime() + dayMs) : null;
      const before = start
        ? await tx.ledgerEntry.aggregate({
            where: {
              tenantId: scope.tenantId,
              branchId: scope.branchId,
              partyType: "CUSTOMER",
              partyId: customerId,
              createdAt: { lt: start },
            },
            _sum: { debitPaisa: true, creditPaisa: true },
          })
        : null;
      let openingPaisa = (before?._sum.debitPaisa ?? 0n) - (before?._sum.creditPaisa ?? 0n);
      const entries = await tx.ledgerEntry.findMany({
        where: {
          tenantId: scope.tenantId,
          branchId: scope.branchId,
          partyType: "CUSTOMER",
          partyId: customerId,
          createdAt: { gte: start ?? undefined, lt: end ?? undefined },
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      });
      const references = await this.references(
        tx,
        entries.map((entry) => entry.documentId),
      );
      const rows = entries.map((entry) => {
        openingPaisa += entry.debitPaisa - entry.creditPaisa;
        return {
          id: entry.id,
          date: entry.createdAt,
          type: entry.type,
          reference: references.get(entry.documentId) ?? null,
          debitPaisa: entry.debitPaisa,
          creditPaisa: entry.creditPaisa,
          balancePaisa: openingPaisa,
        };
      });
      return {
        customer,
        from: from ?? null,
        to: to ?? null,
        openingPaisa: (before?._sum.debitPaisa ?? 0n) - (before?._sum.creditPaisa ?? 0n),
        closingPaisa: openingPaisa,
        rows,
      };
    });
  }

  @Get(":customer")
  detail(@Param("branch") branch: string, @Param("customer") key: string) {
    const customerId = parse(id, key);
    return this.run(branch, async (tx, scope) => {
      const customer = await tx.customer.findFirst({ where: { id: customerId } });
      if (!customer) throw new NotFoundException("Customer unavailable");
      const [credit, invoices, entries, payments, sales] = await Promise.all([
        creditSnapshot(tx, scope, customerId),
        openInvoices(tx, scope, customerId),
        tx.ledgerEntry.findMany({
          where: {
            tenantId: scope.tenantId,
            branchId: scope.branchId,
            partyType: "CUSTOMER",
            partyId: customerId,
          },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 200,
        }),
        tx.payment.findMany({
          where: {
            tenantId: scope.tenantId,
            branchId: scope.branchId,
            partyType: "CUSTOMER",
            partyId: customerId,
          },
          include: { paymentAllocationRows: true },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 100,
        }),
        tx.sale.findMany({
          where: { branchId: scope.branchId, customerId },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 60,
          select: {
            id: true,
            number: true,
            fiscalYear: true,
            createdAt: true,
            totalPaisa: true,
            returnedPaisa: true,
            paidPaisa: true,
            status: true,
            saleType: true,
            buyerType: true,
          },
        }),
      ]);
      const references = await this.references(
        tx,
        entries.map((entry) => entry.documentId),
      );
      return {
        customer: {
          ...customer,
          licenseExpiry: customer.licenseExpiry
            ? customer.licenseExpiry.toISOString().slice(0, 10)
            : null,
        },
        credit,
        aging: agingBuckets(invoices),
        invoices,
        entries: entries.map((entry) => ({
          ...entry,
          reference: references.get(entry.documentId) ?? null,
        })),
        payments,
        sales: sales.map((sale) => ({ ...sale, duePaisa: saleDue(sale) })),
      };
    });
  }

  private async references(tx: Tx, documentIds: string[]) {
    const ids = [...new Set(documentIds)];
    if (!ids.length) return new Map<string, string>();
    const [sales, payments] = await Promise.all([
      tx.sale.findMany({ where: { id: { in: ids } }, select: { id: true, number: true } }),
      tx.payment.findMany({ where: { id: { in: ids } }, select: { id: true, method: true } }),
    ]);
    return new Map<string, string>([
      ...sales.map((sale) => [sale.id, sale.number] as [string, string]),
      ...payments.map(
        (row) =>
          [row.id, row.method.charAt(0) + row.method.slice(1).toLowerCase() + " payment"] as [
            string,
            string,
          ],
      ),
    ]);
  }

  @Post()
  @RequirePermissions("customer.manage")
  write(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(command, body);
    return this.run(branch, async (tx, scope) => {
      if (input.action === "save") {
        const data = normalise(input);
        const phoneKey = data.phone.trim();
        if (phoneKey)
          await lockKey(tx, "customer-phone:" + scope.tenantId + ":" + phoneKey.toLowerCase());
        await assertPhoneFree(tx, scope.tenantId, data.phone, input.id);
        if (input.id) {
          const changed = await tx.customer.updateMany({
            where: { id: input.id },
            data,
          });
          if (!changed.count) throw new NotFoundException("Customer unavailable");
          await this.audit.record(tx, {
            tenantId: scope.tenantId,
            actorUserId: scope.userId,
            action: "CUSTOMER_UPDATE",
            entityType: "customer",
            entityId: input.id,
            after: { name: data.name, branchId: scope.branchId },
          });
          return { id: input.id };
        }
        const customer = await tx.customer
          .create({ data: { tenantId: scope.tenantId, ...data }, select: { id: true } })
          .catch((error: unknown) => {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
              throw new ConflictException(
                "That drug licence number or phone number is already in use",
              );
            throw error;
          });
        await this.audit.record(tx, {
          tenantId: scope.tenantId,
          actorUserId: scope.userId,
          action: "CUSTOMER_CREATE",
          entityType: "customer",
          entityId: customer.id,
          after: { name: data.name, branchId: scope.branchId },
        });
        return customer;
      }

      if (input.action === "block" || input.action === "unblock") {
        const blocked = input.action === "block";
        const changed = await tx.customer.updateMany({
          where: { id: input.customerId },
          data: { blocked },
        });
        if (!changed.count) throw new NotFoundException("Customer unavailable");
        await lockKey(tx, "customer:" + input.customerId);
        await this.audit.record(tx, {
          tenantId: scope.tenantId,
          actorUserId: scope.userId,
          action: blocked ? "CUSTOMER_BLOCK" : "CUSTOMER_UNBLOCK",
          entityType: "customer",
          entityId: input.customerId,
          after: { branchId: scope.branchId },
        });
        return { id: input.customerId, blocked };
      }

      if (input.action === "import") {
        return this.importCustomers(tx, scope, input.rows);
      }

      return this.receive(tx, scope, input);
    });
  }

  private async receive(tx: Tx, scope: ServiceScope, input: z.infer<typeof payment>) {
    await lockKey(tx, "customer-payment:" + input.requestId);
    const party = {
      tenantId: scope.tenantId,
      branchId: scope.branchId,
      partyType: "CUSTOMER",
      partyId: input.customerId,
    };
    const prior = await tx.payment.findFirst({
      where: { ...party, requestId: input.requestId, collectedBy: scope.userId },
      select: { id: true },
    });
    if (prior) return prior;
    await lockKey(tx, "customer:" + input.customerId);
    if (!(await tx.customer.findFirst({ where: { id: input.customerId }, select: { id: true } })))
      throw new NotFoundException("Customer unavailable");
    const invoices = await openInvoices(tx, scope, input.customerId);
    const totalDue = sumPaisa(invoices.map((invoice) => invoice.duePaisa));
    if (input.amount > totalDue)
      throw new BadRequestException("Payment exceeds the customer's outstanding balance");
    const selected = input.saleId ? invoices.find((invoice) => invoice.id === input.saleId) : null;
    if (input.saleId && !selected)
      throw new BadRequestException("Select an open invoice for this customer");
    const queue = selected
      ? [selected, ...invoices.filter((invoice) => invoice.id !== selected.id)]
      : invoices;
    const created = await tx.payment.create({
      data: {
        ...party,
        method: input.method,
        amountPaisa: input.amount,
        collectedBy: scope.userId,
        requestId: input.requestId,
      },
      select: { id: true },
    });
    let left = input.amount;
    const allocations: { documentId: string; amountPaisa: bigint }[] = [];
    for (const invoice of queue) {
      if (!left) break;
      const amountPaisa = left < invoice.duePaisa ? left : invoice.duePaisa;
      if (invoice.source === "SALE") {
        const sale = await tx.sale.findFirstOrThrow({
          where: { id: invoice.id },
          select: { totalPaisa: true, returnedPaisa: true, paidPaisa: true },
        });
        const paidPaisa = (sale.paidPaisa ?? 0n) + amountPaisa;
        await tx.sale.update({
          where: { id: invoice.id },
          data: {
            paidPaisa,
            status: saleStatus(sale.totalPaisa - sale.returnedPaisa, paidPaisa),
          },
        });
      }
      allocations.push({ documentId: invoice.id, amountPaisa });
      left -= amountPaisa;
    }
    await tx.paymentAllocation.createMany({
      data: allocations.map((allocation) => ({
        ...allocation,
        tenantId: scope.tenantId,
        paymentId: created.id,
      })),
    });
    await tx.ledgerEntry.create({
      data: {
        ...party,
        documentId: created.id,
        type: "PAYMENT",
        debitPaisa: 0n,
        creditPaisa: input.amount,
      },
    });
    await this.audit.record(tx, {
      tenantId: scope.tenantId,
      actorUserId: scope.userId,
      action: "CUSTOMER_PAYMENT",
      entityType: "customer",
      entityId: input.customerId,
      after: {
        paymentId: created.id,
        amountPaisa: input.amount.toString(),
        branchId: scope.branchId,
      },
    });
    return { id: created.id, allocations };
  }

  private async importCustomers(tx: Tx, scope: ServiceScope, rawRows: unknown[]) {
    const existing = await tx.customer.findMany({
      select: { name: true, phone: true, licenseNo: true },
    });
    const key = (name: string, phone: string) =>
      JSON.stringify([name.trim().toLowerCase(), phone.trim().toLowerCase()]);
    const seen = new Set(existing.map((row) => key(row.name, row.phone)));
    const phones = new Set(
      existing.map((row) => row.phone.trim().toLowerCase()).filter((value) => value.length > 0),
    );
    const licences = new Set(
      existing.filter((row) => row.licenseNo).map((row) => row.licenseNo!.toLowerCase()),
    );
    const errors: { row: number; message: string }[] = [];
    const createRows: {
      id: string;
      tenantId: string;
      name: string;
      customerType: string;
      phone: string;
      ntn: string;
      strn: string;
      filerStatus: string;
      licenseNo: string | null;
      licenseExpiry: Date | null;
      creditLimitPaisa: bigint | null;
      creditDays: number | null;
    }[] = [];
    const openings: { customerId: string; balance: bigint }[] = [];
    const money = (value: string, field: string) => {
      if (!value) return null;
      const parsed = rupees.safeParse(value);
      if (!parsed.success)
        throw new BadRequestException(field + " must be rupees with up to two decimals");
      return parsed.data;
    };
    for (let index = 0; index < rawRows.length; index++) {
      const parsed = importRow.safeParse(rawRows[index]);
      if (!parsed.success) {
        errors.push({ row: index + 2, message: issues(parsed.error) });
        continue;
      }
      const row = parsed.data;
      try {
        const customerKey = key(row.name, row.phone);
        if (seen.has(customerKey)) {
          errors.push({ row: index + 2, message: "Customer name and phone already exist" });
          continue;
        }
        const phoneKey = row.phone.trim().toLowerCase();
        if (phoneKey && phones.has(phoneKey)) {
          errors.push({ row: index + 2, message: "Phone number already has a customer account" });
          continue;
        }
        const licenseNo = row.licenseNo || null;
        let licenseExpiry: Date | null = null;
        if (licenseNo) {
          const expiry = z.string().date().safeParse(row.licenseExpiry);
          if (!expiry.success) {
            errors.push({ row: index + 2, message: "Enter the licence expiry as YYYY-MM-DD" });
            continue;
          }
          licenseExpiry = new Date(expiry.data);
          const licenceKey = licenseNo.toLowerCase();
          if (licences.has(licenceKey)) {
            errors.push({ row: index + 2, message: "Drug licence number already in use" });
            continue;
          }
          licences.add(licenceKey);
        } else if (row.licenseExpiry) {
          errors.push({ row: index + 2, message: "Enter the licence number with its expiry" });
          continue;
        }
        const creditLimitPaisa = money(row.creditLimit, "Credit limit");
        let creditDays: number | null = null;
        if (row.creditDays) {
          const days = Number(row.creditDays);
          if (!Number.isInteger(days) || days < 0 || days > 3650) {
            errors.push({ row: index + 2, message: "Credit days must be 0 to 3650" });
            continue;
          }
          creditDays = days;
        }
        const balance = money(row.balance, "Opening balance");
        if (balance !== null && balance <= 0n) {
          errors.push({ row: index + 2, message: "Opening balance must be positive" });
          continue;
        }
        seen.add(customerKey);
        if (phoneKey) phones.add(phoneKey);
        const customerId = randomUUID();
        createRows.push({
          id: customerId,
          tenantId: scope.tenantId,
          name: row.name,
          customerType: row.customerType,
          phone: row.phone.replace(/[\s-]/g, ""),
          ntn: row.ntn,
          strn: row.strn,
          filerStatus: row.filerStatus,
          licenseNo,
          licenseExpiry,
          creditLimitPaisa,
          creditDays,
        });
        if (balance !== null) openings.push({ customerId, balance });
      } catch (error) {
        errors.push({
          row: index + 2,
          message: error instanceof Error ? error.message : "Invalid row",
        });
      }
    }
    if (createRows.length) await tx.customer.createMany({ data: createRows });
    if (openings.length)
      await tx.ledgerEntry.createMany({
        data: openings.map(({ customerId, balance }) => ({
          tenantId: scope.tenantId,
          branchId: scope.branchId,
          partyType: "CUSTOMER",
          partyId: customerId,
          documentId: randomUUID(),
          type: "OPENING",
          debitPaisa: balance,
          creditPaisa: 0n,
        })),
      });
    await this.audit.record(tx, {
      tenantId: scope.tenantId,
      actorUserId: scope.userId,
      action: "CUSTOMER_IMPORT",
      entityType: "customer",
      entityId: null,
      after: { created: createRows.length, skipped: errors.length, branchId: scope.branchId },
    });
    return { created: createRows.length, skipped: errors.length, errors };
  }
}

@Module({ controllers: [CustomersController, PricingController] })
export class CustomerModule {}
