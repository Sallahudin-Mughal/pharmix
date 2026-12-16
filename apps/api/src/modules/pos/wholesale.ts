import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Post,
  Query,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { allocate, sumPaisa, toJsonSafe, toPaisa } from "@pharmix/shared";
import { createHash } from "node:crypto";
import { z } from "zod";
import { AuditService } from "../../common/audit/audit.service";
import { RequirePermissions } from "../../common/auth/decorators";
import { PermissionsService } from "../../common/auth/permissions.service";
import { FeaturesService } from "../../common/features/features.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { id, parse } from "../catalog/schema";
import { assertCredit, creditSnapshot } from "../customer/credit";
import { wholesaleQuote } from "../customer/pricing";
import { DocumentSequenceService } from "../document/document-sequence.service";
import { today } from "../inventory/stock";
import { lockKey, postCustomerSale, returnInput, returnSale, status } from "./accounts";

const claimAmount = z
  .string()
  .trim()
  .regex(/^\d{1,10}(\.\d{1,2})?$/, "Enter rupees with up to two decimal places");
const claimInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("create"),
    returnId: id,
    amount: claimAmount.refine((value) => Number(value) > 0, "Enter a positive claim amount"),
  }),
  z.object({ action: z.literal("approve"), claimId: id }),
  z.object({
    action: z.literal("settle"),
    claimId: id,
    amount: claimAmount,
    reference: z.string().trim().min(1).max(120),
  }),
]);

type Tx = Prisma.TransactionClient;
type Scope = { tenantId: string; branchId: string; cashierId: string };
const invoice = z
  .object({
    customerId: id,
    items: z
      .array(
        z.object({
          medicineId: id,
          unit: z.string().min(1).max(120),
          quantity: z.number().int().min(1).max(100000),
        }),
      )
      .min(1)
      .max(50),
  })
  .refine(
    (value) =>
      new Set(value.items.map((item) => item.medicineId.toLowerCase())).size === value.items.length,
    "Choose each medicine once and set its total quantity",
  );
const checkout = z.object({
  invoice,
  version: z.string().length(64),
  requestId: id,
  payment: z.enum(["CREDIT", "CASH"]),
  overrideCredit: z.boolean().default(false),
});
const saleResult = {
  id: true,
  number: true,
  totalPaisa: true,
  paidPaisa: true,
  status: true,
} as const;
const medicineFields = {
  id: true,
  brand: true,
  generic: true,
  formula: true,
  strength: true,
  form: true,
  unit: true,
  hsCode: true,
  units: { select: { name: true, factor: true }, orderBy: { factor: "asc" as const } },
} as const;

@Controller("wholesale/:branch")
@RequirePermissions("sale.create")
export class WholesaleController {
  constructor(
    private readonly db: PrismaService,
    private readonly context: TenantContext,
    private readonly features: FeaturesService,
    private readonly permissions: PermissionsService,
    private readonly audit: AuditService,
    private readonly numbers: DocumentSequenceService,
  ) {}

  private run<T>(branch: string, work: (tx: Tx, scope: Scope, fbrRequired: boolean) => Promise<T>) {
    const { tenantId, userId, role } = this.context.require();
    const branchId = parse(id, branch);
    return this.db.withTenant(tenantId, async (tx) => {
      const location = await tx.branch.findFirst({
        where: {
          id: branchId,
          tenantId,
          isActive: true,
          userAccess: ["OWNER", "MANAGER", "SUPER_ADMIN"].includes(role)
            ? undefined
            : { some: { userId } },
        },
        select: { tenant: { select: { businessType: true, fbrIntegrationRequired: true } } },
      });
      if (
        !location ||
        !(await this.features.read(tx, tenantId, location.tenant.businessType))[
          "wholesale.invoicing"
        ]
      )
        throw new ForbiddenException("Wholesale invoicing is unavailable for this branch");
      return toJsonSafe(
        await work(
          tx,
          { tenantId, branchId, cashierId: userId },
          location.tenant.fbrIntegrationRequired,
        ),
      );
    });
  }

  @Get()
  options(@Param("branch") branch: string) {
    return this.run(branch, async (tx, { tenantId, branchId }) => ({
      customers: await tx.customer.findMany({
        where: { tenantId },
        select: { id: true, name: true, phone: true, blocked: true },
        orderBy: [{ name: "asc" }, { id: "asc" }],
      }),
      medicines: await tx.medicine.findMany({
        where: { tenantId },
        select: medicineFields,
        orderBy: [{ brand: "asc" }, { id: "asc" }],
      }),
      recent: await tx.sale.findMany({
        where: { tenantId, branchId, saleType: "WHOLESALE" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
        select: { ...saleResult, createdAt: true, customer: { select: { name: true } } },
      }),
    }));
  }

  @Get("returns")
  returns(@Param("branch") branch: string, @Query("q") term?: string) {
    const q = parse(z.string().trim().max(100).optional(), term);
    return this.run(branch, async (tx, { tenantId, branchId }) => ({
      invoices: await tx.sale.findMany({
        where: {
          tenantId,
          branchId,
          saleType: "WHOLESALE",
          number: q ? { contains: q, mode: "insensitive" } : undefined,
        },
        take: 30,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: { id: true, number: true, customer: { select: { name: true } } },
      }),
      returns: await tx.saleReturn.findMany({
        where: {
          tenantId,
          branchId,
          sale: {
            saleType: "WHOLESALE",
            number: q ? { contains: q, mode: "insensitive" } : undefined,
          },
        },
        take: 100,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        select: {
          id: true,
          number: true,
          quantity: true,
          reason: true,
          amountPaisa: true,
          refundPaisa: true,
          createdAt: true,
          sale: { select: { number: true } },
          saleItem: {
            select: {
              label: true,
              batchNo: true,
              expiry: true,
              batch: {
                select: {
                  item: { select: { grn: { select: { supplier: { select: { name: true } } } } } },
                },
              },
            },
          },
          expiryClaim: { include: { supplier: { select: { name: true } } } },
        },
      }),
      canManageClaims: this.permissions.has(this.context.require().role, "purchase.manage"),
    }));
  }

  @Get("returns/:sale")
  returnLines(@Param("branch") branch: string, @Param("sale") sale: string) {
    const saleId = parse(id, sale);
    return this.run(branch, async (tx, { tenantId, branchId }) => {
      const record = await tx.sale.findFirst({
        where: { tenantId, branchId, id: saleId, saleType: "WHOLESALE" },
        select: {
          saleReturnRows: { select: { saleItemId: true, quantity: true } },
          saleItemRows: {
            select: {
              id: true,
              label: true,
              batchNo: true,
              expiry: true,
              quantity: true,
              bonusQuantity: true,
            },
            orderBy: [{ label: "asc" }, { id: "asc" }],
          },
        },
      });
      if (!record) throw new NotFoundException("Wholesale invoice unavailable");
      const returned = new Map<string, number>();
      for (const note of record.saleReturnRows)
        returned.set(note.saleItemId, (returned.get(note.saleItemId) ?? 0) + note.quantity);
      return record.saleItemRows
        .map((line) => ({
          ...line,
          remaining: line.quantity - line.bonusQuantity - (returned.get(line.id) ?? 0),
        }))
        .filter((line) => line.remaining > 0);
    });
  }

  @Post("returns")
  recordReturn(@Param("branch") branch: string, @Body() body: unknown) {
    const data = parse(
      returnInput.extend({ reason: z.enum(["EXPIRED", "DAMAGED", "NEAR_EXPIRY"]) }),
      body,
    );
    const auth = this.context.require();
    return this.run(branch, async (tx, scope, fbrRequired) => {
      if (fbrRequired)
        throw new ForbiddenException(
          "Wholesale returns require FBR credit-note support for this pharmacy",
        );
      const note = await returnSale(
        tx,
        scope,
        data,
        () =>
          this.numbers.allocate(tx, scope.tenantId, auth, {
            branchId: scope.branchId,
            docType: "CREDIT_NOTE",
          }),
        "WHOLESALE",
      );
      // Idempotent replays reuse the same note and audit entry.
      const audited = await tx.auditLog.findFirst({
        where: {
          tenantId: scope.tenantId,
          entityType: "sale_return",
          entityId: note.id,
          action: "WHOLESALE_RETURN",
        },
      });
      if (!audited)
        await this.audit.record(tx, {
          tenantId: scope.tenantId,
          actorUserId: auth.userId,
          entityType: "sale_return",
          entityId: note.id,
          action: "WHOLESALE_RETURN",
          after: {
            number: note.number,
            invoiceId: data.saleId,
            reason: data.reason,
            quantity: data.quantity,
          },
        });
      return note;
    });
  }

  @Post("claims")
  claim(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(claimInput, body);
    const auth = this.context.require();
    if (!this.permissions.has(auth.role, "purchase.manage"))
      throw new ForbiddenException("Supplier claim permission required");
    return this.run(branch, async (tx, { tenantId, branchId }) => {
      let claimId: string;
      if (input.action === "create") {
        await lockKey(tx, input.returnId.toLowerCase());
        const returned = await tx.saleReturn.findFirst({
          where: { id: input.returnId, tenantId, branchId, sale: { saleType: "WHOLESALE" } },
          select: {
            id: true,
            expiryClaim: { select: { id: true, requestedPaisa: true } },
            saleItem: {
              select: {
                batch: { select: { item: { select: { grn: { select: { supplierId: true } } } } } },
              },
            },
          },
        });
        if (!returned) throw new NotFoundException("Wholesale return unavailable");
        const supplierId = returned.saleItem.batch.item?.grn.supplierId;
        if (!supplierId)
          throw new BadRequestException("The returned batch has no linked supplier receipt");
        if (returned.expiryClaim) {
          if (returned.expiryClaim.requestedPaisa !== toPaisa(input.amount))
            throw new ConflictException("A claim already exists for this return");
          return { id: returned.expiryClaim.id };
        }
        claimId = (
          await tx.expiryClaim.create({
            data: {
              tenantId,
              returnId: returned.id,
              supplierId,
              requestedPaisa: toPaisa(input.amount),
            },
            select: { id: true },
          })
        ).id;
      } else {
        claimId = input.claimId;
        const where = { id: claimId, tenantId, customerReturn: { branchId } };
        const previous = await tx.expiryClaim.findFirst({ where });
        if (!previous) throw new NotFoundException("Claim unavailable");
        const next = input.action === "approve" ? "APPROVED" : "SETTLED";
        if (previous.status === next) {
          if (
            input.action === "settle" &&
            (previous.settledPaisa !== toPaisa(input.amount) ||
              previous.settlementReference !== input.reference)
          )
            throw new ConflictException("Claim already settled with different details");
          return { id: previous.id };
        }
        const expected = input.action === "approve" ? "PENDING" : "APPROVED";
        const changed = await tx.expiryClaim.updateMany({
          where: { ...where, status: expected },
          data:
            input.action === "approve"
              ? { status: next, approvedAt: new Date() }
              : {
                  status: next,
                  settledAt: new Date(),
                  settledPaisa: toPaisa(input.amount),
                  settlementReference: input.reference,
                },
        });
        if (!changed.count)
          throw new ConflictException("Claim status changed. Refresh before updating it.");
      }
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        entityId: claimId,
        entityType: "expiry_claim",
        action: "expiry_claim." + input.action,
        after: input,
      });
      return { id: claimId };
    });
  }

  private async calculate(tx: Tx, scope: Scope, input: z.infer<typeof invoice>, lock: boolean) {
    const { tenantId, branchId } = scope;
    const date = today();
    const ids = input.items.map((item) => item.medicineId.toLowerCase());
    if (lock) {
      await tx.$queryRaw(Prisma.sql`SELECT id FROM stock_batches WHERE tenant_id=${tenantId}::uuid
        AND branch_id=${branchId}::uuid AND medicine_id IN (${Prisma.join(ids.map((value) => Prisma.sql`${value}::uuid`))})
        AND quantity>0 AND expiry>${new Date(date)} ORDER BY id FOR UPDATE`);
      await lockKey(tx, input.customerId.toLowerCase());
    }
    const medicines = new Map(
      (
        await tx.medicine.findMany({ where: { tenantId, id: { in: ids } }, select: medicineFields })
      ).map((m) => [m.id, m]),
    );
    const lines = [];
    const rows: Omit<Prisma.SaleItemCreateManyInput, "tenantId" | "saleId">[] = [];
    for (const item of input.items) {
      const medicine = medicines.get(item.medicineId.toLowerCase());
      const unit = medicine?.units.find((u) => u.name === item.unit);
      if (!medicine || !unit)
        throw new BadRequestException("Medicine or unit changed. Select it again.");
      const label = [medicine.brand, medicine.strength, medicine.form].filter(Boolean).join(" ");
      const quantity = item.quantity * unit.factor;
      if (quantity > 2147483647)
        throw new BadRequestException(label + " quantity exceeds stock limits");
      const quote = await wholesaleQuote(tx, tenantId, branchId, {
        action: "preview",
        customerId: input.customerId,
        medicineId: medicine.id,
        quantity,
        date,
      });
      if (!quote.allocations)
        throw new BadRequestException(
          label +
            " needs " +
            quote.units +
            " units including the bonus. Available: " +
            quote.available,
        );
      let remainingPaid = quantity;
      const paid = quote.allocations.map((pick) => {
        const units = Math.min(remainingPaid, pick.quantity);
        remainingPaid -= units;
        return units;
      });
      const discounts = allocate(quote.discount, paid.map(BigInt));
      quote.allocations.forEach(({ batch, quantity: allocated, cost }, index) => {
        const discountPaisa = discounts[index]!;
        rows.push({
          medicineId: medicine.id,
          batchId: batch.id,
          label,
          batchNo: batch.batchNo,
          expiry: batch.expiry,
          unit: unit.name,
          factor: unit.factor,
          quantity: allocated,
          bonusQuantity: allocated - paid[index]!,
          unitPricePaisa: quote.rate,
          discountPaisa,
          billDiscountPaisa: 0n,
          taxRateBps: 0,
          taxPaisa: 0n,
          lineTotalPaisa: quote.rate * BigInt(paid[index]!) - discountPaisa,
          costTotalPaisa: cost,
          mrpPaisa: batch.mrpPaisa,
          packSize: batch.packSize,
          hsCode: medicine.hsCode,
          priceListId: quote.listId,
        });
      });
      lines.push({
        label,
        unit: unit.name,
        quantity: item.quantity,
        paidUnits: quantity,
        bonus: quote.bonus,
        list: quote.list,
        scheme: quote.scheme,
        rate: quote.rate,
        discount: quote.discount,
        total: quote.total,
      });
    }
    const subtotalPaisa = sumPaisa(lines.map((line) => line.rate * BigInt(line.paidUnits)));
    const discountPaisa = sumPaisa(lines.map((line) => line.discount));
    const totalPaisa = subtotalPaisa - discountPaisa;
    const version = createHash("sha256")
      .update(JSON.stringify(toJsonSafe({ input, date, lines, rows })))
      .digest("hex");
    return { lines, rows, subtotalPaisa, discountPaisa, totalPaisa, version };
  }

  @Post("quote")
  quote(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(invoice, body);
    return this.run(branch, async (tx, scope, fbrRequired) => {
      const { rows: _rows, ...quote } = await this.calculate(tx, scope, input, false);
      const snapshot = await creditSnapshot(tx, scope, input.customerId);
      return {
        ...quote,
        credit: snapshot,
        fbrRequired,
        canOverride: this.permissions.has(this.context.require().role, "credit.override"),
      };
    });
  }

  @Post("checkout")
  commit(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(checkout, body);
    const auth = this.context.require();
    return this.run(branch, async (tx, scope, fbrRequired) => {
      const { tenantId, branchId } = scope;
      await lockKey(tx, input.requestId.toLowerCase());
      const prior = await tx.sale.findFirst({
        where: { tenantId, requestId: input.requestId },
        select: { ...saleResult, branchId: true, saleType: true, customerId: true },
      });
      if (prior) {
        if (
          prior.saleType !== "WHOLESALE" ||
          prior.branchId !== branchId ||
          prior.customerId !== input.invoice.customerId.toLowerCase()
        )
          throw new ConflictException("Request already used for another invoice");
        const {
          saleType: _saleType,
          branchId: _branchId,
          customerId: _customerId,
          ...result
        } = prior;
        return result;
      }
      if (fbrRequired)
        throw new ForbiddenException(
          "Wholesale posting requires tax and FBR support for this pharmacy",
        );
      const quote = await this.calculate(tx, scope, input.invoice, true);
      if (quote.version !== input.version)
        throw new ConflictException("Pricing or stock changed. Preview the invoice again.");
      if (quote.totalPaisa <= 0n) throw new BadRequestException("Invoice total must be positive");
      const customerId = input.invoice.customerId.toLowerCase();
      const paidPaisa = input.payment === "CASH" ? quote.totalPaisa : 0n;
      const credit = await assertCredit(tx, scope, customerId, quote.totalPaisa - paidPaisa, {
        override: input.overrideCredit,
        canOverride: this.permissions.has(auth.role, "credit.override"),
      });
      const customer = await tx.customer.findFirstOrThrow({
        where: { id: customerId, tenantId },
        select: { filerStatus: true },
      });
      const { number, fiscalYear } = await this.numbers.allocate(tx, tenantId, auth, {
        branchId,
        docType: "WSALE",
      });
      const sale = await tx.sale.create({
        data: {
          ...scope,
          customerId,
          requestId: input.requestId,
          number,
          fiscalYear,
          saleType: "WHOLESALE",
          buyerType: customer.filerStatus,
          subtotalPaisa: quote.subtotalPaisa,
          discountPaisa: quote.discountPaisa,
          totalPaisa: quote.totalPaisa,
          taxPaisa: 0n,
          roundOffPaisa: 0n,
          isOffline: false,
          fbrStatus: "NOT_REQUIRED",
          paidPaisa,
          status: status(quote.totalPaisa, paidPaisa),
        },
        select: saleResult,
      });
      await tx.saleItem.createMany({
        data: quote.rows.map((row) => ({ ...row, tenantId, saleId: sale.id })),
      });
      for (const row of quote.rows) {
        const { count } = await tx.stockBatch.updateMany({
          where: {
            id: row.batchId,
            tenantId,
            branchId,
            quantity: { gte: row.quantity },
            expiry: { gt: new Date(today()) },
          },
          data: { quantity: { decrement: row.quantity } },
        });
        if (!count) throw new ConflictException("Batch unavailable");
      }
      await tx.stockMovement.createMany({
        data: quote.rows.flatMap((row) => {
          const common = {
            tenantId,
            batchId: row.batchId,
            fromBranchId: branchId,
            documentId: sale.id,
          };
          const bonus = row.bonusQuantity ?? 0;
          return [
            { ...common, type: "SALE", quantity: row.quantity - bonus },
            { ...common, type: "SALE_BONUS", quantity: bonus },
          ].filter((movement) => movement.quantity > 0);
        }),
      });
      const payments = paidPaisa > 0n ? [{ method: "CASH", amountPaisa: Number(paidPaisa) }] : [];
      await postCustomerSale(tx, scope, customerId, sale.id, quote.totalPaisa, payments);
      if (paidPaisa > 0n)
        await tx.salePayment.create({
          data: { tenantId, saleId: sale.id, method: "CASH", amountPaisa: paidPaisa },
        });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        entityType: "sale",
        entityId: sale.id,
        action: "WHOLESALE_SALE",
        after: {
          number,
          branchId,
          totalPaisa: String(quote.totalPaisa),
          lines: quote.lines.length,
          creditOverride: credit.overrideReasons,
        },
      });
      return sale;
    });
  }
}
