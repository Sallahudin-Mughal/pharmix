import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  NotFoundException,
  Param,
  Patch,
  Post,
  Query,
  ServiceUnavailableException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  allocate,
  MAX_SAFE_PAISA,
  isWholesalePack,
  wholesaleBoxFactor,
  wholesalePackKind,
  roundHalfUpDivide,
  sumPaisa,
  toJsonSafe,
  toPaisa,
  type WholesaleInvoiceDocument,
} from "@pharmix/shared";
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
import { loadCustomerWholesaleRates, loadWholesalePricing } from "../customer/pricing";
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
const manualMoney = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/);
const invoice = z
  .object({
    customerId: id,
    items: z
      .array(
        z.object({
          medicineId: id,
          unit: z.string().min(1).max(120),
          quantity: z.number().int().min(1).max(100000),
          manualRate: manualMoney
            .refine((value) => Number(value) > 0, "Rate must be positive")
            .optional(),
          manualDiscount: manualMoney.optional(),
          manualBonusPacks: z.number().int().min(0).max(100000).optional(),
          warranty: z.boolean().default(false),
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
const invoiceDetails = z.object({
  customerAddress: z.string().trim().max(400).default(""),
  sellerLicence: z.string().trim().max(120).default(""),
  remarks: z.string().trim().max(400).default(""),
  warrantyTerms: z.string().trim().max(1000).default(""),
});
const emptyDetails = invoiceDetails.parse({});
const checkout = z.object({
  invoice,
  version: z.string().length(64),
  requestId: id,
  payment: z.enum(["CREDIT", "CASH"]),
  overrideCredit: z.boolean().default(false),
  details: invoiceDetails.default(emptyDetails),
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

async function documentIdentity(tx: Tx, scope: Scope, cashierId = scope.cashierId) {
  const [branch, cashier] = await Promise.all([
    tx.branch.findUniqueOrThrow({
      where: { id: scope.branchId, tenantId: scope.tenantId },
      select: { address: true, phone: true, tenant: { select: { name: true } } },
    }),
    tx.user.findUnique({
      where: { id: cashierId, tenantId: scope.tenantId },
      select: { fullName: true },
    }),
  ]);
  return {
    seller: { name: branch.tenant.name, address: branch.address, phone: branch.phone },
    issuedBy: cashier?.fullName ?? cashierId,
  };
}

function printLines(
  rows: Omit<Prisma.SaleItemCreateManyInput, "tenantId" | "saleId">[],
  warranties: ReadonlySet<string>,
  packRates?: readonly bigint[],
): WholesaleInvoiceDocument["lines"] {
  return rows.map((row, index) => ({
    label: row.label,
    unit: row.unit,
    factor: row.factor,
    paidUnits: row.quantity - (row.bonusQuantity ?? 0),
    bonusUnits: row.bonusQuantity ?? 0,
    batchNo: row.batchNo,
    packRatePaisa: Number(
      toJsonSafe(packRates?.[index] ?? BigInt(row.unitPricePaisa) * BigInt(row.factor)),
    ),
    discountPaisa: Number(toJsonSafe(BigInt(row.discountPaisa))),
    totalPaisa: Number(toJsonSafe(BigInt(row.lineTotalPaisa))),
    warranty: warranties.has(row.medicineId),
  }));
}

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

  private run<T>(
    branch: string,
    work: (tx: Tx, scope: Scope, fbrRequired: boolean, wholesaleOnly: boolean) => Promise<T>,
    operation?: "quote" | "checkout" | "invoice change" | "load returns",
  ) {
    const { tenantId, userId, role } = this.context.require();
    const branchId = parse(id, branch);
    return this.db
      .withTenant(
        tenantId,
        async (tx) => {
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
              location.tenant.businessType === "WHOLESALE",
            ),
          );
        },
        operation ? { timeout: 25000 } : undefined,
      )
      .catch((cause: unknown) => {
        if (
          operation &&
          cause instanceof Prisma.PrismaClientKnownRequestError &&
          ["P2024", "P2028", "P2034"].includes(cause.code)
        ) {
          throw new ServiceUnavailableException(
            operation === "quote"
              ? "Invoice preview took too long to calculate. Select Retry calculation."
              : operation === "load returns"
                ? "Wholesale returns took too long to load. Try again."
                : "The invoice update could not finish. Try again.",
          );
        }
        throw cause;
      });
  }

  @Get()
  options(@Param("branch") branch: string) {
    return this.run(branch, async (tx, { tenantId, branchId }, _fbrRequired, wholesaleOnly) => {
      const [customers, catalog, batches, recent] = await Promise.all([
        tx.customer.findMany({
          where: { tenantId },
          select: { id: true, name: true, phone: true, blocked: true },
          orderBy: [{ name: "asc" }, { id: "asc" }],
        }),
        tx.medicine.findMany({
          where: { tenantId },
          select: medicineFields,
          orderBy: [{ brand: "asc" }, { id: "asc" }],
        }),
        tx.stockBatch.findMany({
          where: { tenantId, branchId, quantity: { gt: 0 }, expiry: { gt: new Date(today()) } },
          orderBy: [{ expiry: "asc" }, { createdAt: "asc" }, { id: "asc" }],
          select: { medicineId: true, quantity: true, tpPaisa: true, packSize: true },
        }),
        tx.sale.findMany({
          where: { tenantId, branchId, saleType: "WHOLESALE", status: { not: "VOID" } },
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 20,
          select: {
            ...saleResult,
            returnedPaisa: true,
            fbrStatus: true,
            fbrInvoiceNo: true,
            createdAt: true,
            customer: { select: { name: true } },
            _count: { select: { saleReturnRows: true } },
          },
        }),
      ]);
      const boxFactors = new Map(
        catalog.map((medicine) => [medicine.id, wholesaleBoxFactor(medicine.unit, medicine.units)]),
      );
      const availableByMedicine = new Map<string, number>();
      const stockRates = new Map<string, { paisa: bigint; units: number }>();
      for (const { medicineId, quantity, tpPaisa, packSize } of batches) {
        const factor = wholesaleOnly ? (boxFactors.get(medicineId) ?? 1) : 1;
        const sellable = quantity - (quantity % factor);
        availableByMedicine.set(medicineId, (availableByMedicine.get(medicineId) ?? 0) + sellable);
        if (sellable > 0 && !stockRates.has(medicineId)) {
          stockRates.set(medicineId, { paisa: tpPaisa, units: packSize });
        }
      }
      const medicines = catalog.map((medicine) => {
        const factor = boxFactors.get(medicine.id);
        return {
          ...medicine,
          availableStock: availableByMedicine.get(medicine.id) ?? 0,
          stockRate: stockRates.get(medicine.id),
          units: medicine.units.filter(
            (unit) =>
              isWholesalePack(unit.name) &&
              (!wholesaleOnly || (factor && unit.factor % factor === 0)),
          ),
        };
      });
      return {
        customers,
        medicines,
        recent: recent.map(({ returnedPaisa, fbrStatus, fbrInvoiceNo, _count, ...sale }) => ({
          ...sale,
          canDelete:
            sale.status === "UNPAID" &&
            sale.paidPaisa === 0n &&
            returnedPaisa === 0n &&
            !_count.saleReturnRows &&
            fbrStatus === "NOT_REQUIRED" &&
            !fbrInvoiceNo,
        })),
      };
    });
  }

  @Get("rates/:customer")
  rates(@Param("branch") branch: string, @Param("customer") customer: string) {
    const customerId = parse(id, customer);
    return this.run(
      branch,
      async (tx, { tenantId }) => {
        const { rates, customer } = await loadCustomerWholesaleRates(
          tx,
          tenantId,
          customerId,
          new Date(today()),
        );
        return { rates, discountBps: customer.discountBps };
      },
      "quote",
    );
  }

  @Get("returns")
  returns(@Param("branch") branch: string, @Query("q") term?: string) {
    const q = parse(z.string().trim().max(100).optional(), term);
    const load = async (tx: Tx, { tenantId, branchId }: Scope) => ({
      invoices: await tx.sale.findMany({
        where: {
          tenantId,
          branchId,
          saleType: "WHOLESALE",
          status: { not: "VOID" },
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
              unit: true,
              factor: true,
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
    });
    return this.run(branch, load, "load returns");
  }

  @Get("returns/:sale")
  returnLines(@Param("branch") branch: string, @Param("sale") sale: string) {
    const saleId = parse(id, sale);
    return this.run(branch, async (tx, { tenantId, branchId }) => {
      const record = await tx.sale.findFirst({
        where: { tenantId, branchId, id: saleId, saleType: "WHOLESALE", status: { not: "VOID" } },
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
              unit: true,
              factor: true,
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
    const { stockUnit, ...data } = parse(
      returnInput.extend({
        reason: z.enum(["EXPIRED", "DAMAGED", "NEAR_EXPIRY"]),
        stockUnit: z.enum(["Box", "Carton"]).optional(),
      }),
      body,
    );
    const auth = this.context.require();
    return this.run(branch, async (tx, scope, fbrRequired, wholesaleOnly) => {
      if (fbrRequired)
        throw new ForbiddenException(
          "Wholesale returns require FBR credit-note support for this pharmacy",
        );
      if (stockUnit || wholesaleOnly) {
        const item = await tx.saleItem.findFirst({
          where: {
            id: data.saleItemId,
            sale: { id: data.saleId, branchId: scope.branchId, saleType: "WHOLESALE" },
          },
          select: { unit: true, factor: true },
        });
        if (!item || !stockUnit || stockUnit !== wholesalePackKind(item.unit)) {
          throw new BadRequestException(
            "Return whole boxes or cartons in the original invoice pack.",
          );
        }
        data.quantity *= item.factor;
        if (data.quantity > 2147483647)
          throw new BadRequestException("Return quantity is too large");
      }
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

  private async calculate(
    tx: Tx,
    scope: Scope,
    input: z.infer<typeof invoice>,
    lock: boolean,
    wholesaleOnly: boolean,
  ) {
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
    const price = await loadWholesalePricing(tx, tenantId, branchId, {
      customerId: input.customerId.toLowerCase(),
      date,
      medicineIds: ids,
    });
    const lines = [];
    const rows: Omit<Prisma.SaleItemCreateManyInput, "tenantId" | "saleId">[] = [];
    const packRates: bigint[] = [];
    const issues: { medicineId: string; message: string }[] = [];
    const canDiscount = this.permissions.has(this.context.require().role, "sale.discount.above_10");
    for (const item of input.items) {
      try {
        if (!isWholesalePack(item.unit)) {
          throw new BadRequestException("Wholesale invoices require Box or Carton units.");
        }
        const medicine = medicines.get(item.medicineId.toLowerCase());
        const unit = medicine?.units.find((u) => u.name === item.unit);
        if (!medicine || !unit)
          throw new BadRequestException("Medicine or unit changed. Select it again.");
        const boxFactor = wholesaleOnly ? wholesaleBoxFactor(medicine.unit, medicine.units) : 1;
        if (!boxFactor || unit.factor % boxFactor) {
          throw new BadRequestException("Set up a valid Box and Carton conversion in Medicines.");
        }
        const label = [medicine.brand, medicine.strength, medicine.form].filter(Boolean).join(" ");
        const quantity = item.quantity * unit.factor;
        if (quantity > 2147483647)
          throw new BadRequestException(label + " quantity exceeds stock limits");
        const manualRate =
          item.manualRate === undefined
            ? undefined
            : { paisa: toPaisa(item.manualRate), units: unit.factor };
        const manualBonusUnits =
          item.manualBonusPacks === undefined ? undefined : item.manualBonusPacks * unit.factor;
        const quote = price(medicine.id, quantity, boxFactor, manualRate, manualBonusUnits);
        if (
          !quote.allocations ||
          quote.gross === null ||
          quote.discount === null ||
          quote.total === null
        )
          throw new BadRequestException(
            `Full ${unit.name.toLowerCase()} available: ${Math.floor(quote.available / unit.factor)}. ` +
              `Requested: ${item.quantity}${quote.bonus ? " plus bonus stock" : ""}.`,
          );
        const discount =
          item.manualDiscount === undefined ? quote.discount : toPaisa(item.manualDiscount);
        if (discount > quote.gross)
          throw new BadRequestException("Discount cannot exceed the line subtotal.");
        if (item.manualDiscount !== undefined && discount * 10n > quote.gross && !canDiscount) {
          throw new BadRequestException("A discount above 10% requires permission.");
        }
        const amounts = manualRate
          ? allocate(
              quote.gross,
              quote.allocations.map((pick) => BigInt(pick.paidUnits)),
            )
          : quote.allocations.map((pick) => pick.gross);
        const discounts = allocate(discount, amounts);
        const soldPackRates = new Set<bigint>();
        quote.allocations.forEach(
          ({ batch, quantity: allocated, paidUnits, cost, ratePaisa, rateUnits }, index) => {
            const discountPaisa = discounts[index]!;
            const packRate = roundHalfUpDivide(ratePaisa * BigInt(unit.factor), BigInt(rateUnits));
            packRates.push(packRate);
            if (paidUnits > 0) soldPackRates.add(packRate);
            rows.push({
              medicineId: medicine.id,
              batchId: batch.id,
              label,
              batchNo: batch.batchNo,
              expiry: batch.expiry,
              unit: unit.name,
              factor: unit.factor,
              quantity: allocated,
              bonusQuantity: allocated - paidUnits,
              unitPricePaisa: roundHalfUpDivide(ratePaisa, BigInt(rateUnits)),
              discountPaisa,
              billDiscountPaisa: 0n,
              taxRateBps: 0,
              taxPaisa: 0n,
              lineTotalPaisa: amounts[index]! - discountPaisa,
              costTotalPaisa: cost,
              mrpPaisa: batch.mrpPaisa,
              packSize: batch.packSize,
              hsCode: medicine.hsCode,
              priceListId: quote.listId,
            });
          },
        );
        lines.push({
          medicineId: medicine.id,
          label,
          unit: wholesalePackKind(unit.name)!,
          quantity: item.quantity,
          paidUnits: quantity,
          bonus: quote.bonus,
          list: quote.list,
          scheme: quote.scheme,
          rate: quote.rate,
          packRatePaisa: soldPackRates.size === 1 ? [...soldPackRates][0]! : null,
          gross: quote.gross,
          discount,
          total: quote.gross - discount,
        });
      } catch (cause) {
        if (lock || !(cause instanceof BadRequestException)) throw cause;
        issues.push({ medicineId: item.medicineId.toLowerCase(), message: cause.message });
      }
    }
    const subtotalPaisa = sumPaisa(lines.map((line) => line.gross));
    if (subtotalPaisa > MAX_SAFE_PAISA)
      throw new BadRequestException("Invoice subtotal is too large.");
    const discountPaisa = sumPaisa(lines.map((line) => line.discount));
    const totalPaisa = subtotalPaisa - discountPaisa;
    const pricedInput = {
      customerId: input.customerId,
      items: input.items.map(
        ({ medicineId, unit, quantity, manualRate, manualDiscount, manualBonusPacks }) => ({
          medicineId,
          unit,
          quantity,
          manualRate,
          manualDiscount,
          manualBonusPacks,
        }),
      ),
    };
    const version = createHash("sha256")
      .update(JSON.stringify(toJsonSafe({ input: pricedInput, date, lines, rows, packRates })))
      .digest("hex");
    return { lines, issues, rows, packRates, subtotalPaisa, discountPaisa, totalPaisa, version };
  }

  @Post("quote")
  quote(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(invoice, body);
    return this.run(
      branch,
      async (tx, scope, fbrRequired, wholesaleOnly) => {
        const [{ rows, packRates, ...quote }, snapshot] = await Promise.all([
          this.calculate(tx, scope, input, false, wholesaleOnly),
          creditSnapshot(tx, scope, input.customerId),
        ]);
        const credit = {
          credit: snapshot,
          fbrRequired,
          canOverride: this.permissions.has(this.context.require().role, "credit.override"),
        };
        if (quote.issues.length) return { ...quote, ...credit, version: null, document: null };

        const document: WholesaleInvoiceDocument = {
          ...(await documentIdentity(tx, scope)),
          number: null,
          issuedAt: new Date().toISOString(),
          customerName: snapshot.customerName,
          details: emptyDetails,
          itemCount: input.items.length,
          totalPaisa: Number(toJsonSafe(quote.totalPaisa)),
          previousBalancePaisa: Number(toJsonSafe(snapshot.outstandingPaisa)),
          paidAtIssuePaisa: null,
          lines: printLines(
            rows,
            new Set(
              input.items
                .filter((item) => item.warranty)
                .map((item) => item.medicineId.toLowerCase()),
            ),
            packRates,
          ),
        };
        return {
          ...quote,
          ...credit,
          document,
        };
      },
      "quote",
    );
  }

  @Get("invoices/:sale")
  invoiceDocument(@Param("branch") branch: string, @Param("sale") saleId: string) {
    const sale = parse(id, saleId);
    return this.run(branch, (tx, scope) => this.readInvoiceDocument(tx, scope, sale));
  }

  private async readInvoiceDocument(
    tx: Tx,
    scope: Scope,
    sale: string,
  ): Promise<WholesaleInvoiceDocument> {
    const record = await tx.sale.findFirst({
      where: {
        id: sale,
        tenantId: scope.tenantId,
        branchId: scope.branchId,
        saleType: "WHOLESALE",
        status: { not: "VOID" },
      },
      select: {
        wholesaleInvoice: true,
        number: true,
        createdAt: true,
        cashierId: true,
        totalPaisa: true,
        customer: { select: { name: true } },
        saleItemRows: { orderBy: [{ label: "asc" }, { expiry: "asc" }, { id: "asc" }] },
      },
    });
    if (!record) throw new NotFoundException("Wholesale invoice unavailable");
    if (record.wholesaleInvoice)
      return record.wholesaleInvoice as unknown as WholesaleInvoiceDocument;

    const document: WholesaleInvoiceDocument = {
      ...(await documentIdentity(tx, scope, record.cashierId)),
      number: record.number,
      issuedAt: record.createdAt.toISOString(),
      customerName: record.customer?.name ?? "Customer",
      details: emptyDetails,
      itemCount: new Set(record.saleItemRows.map((row) => row.medicineId)).size,
      totalPaisa: Number(toJsonSafe(record.totalPaisa)),
      previousBalancePaisa: null,
      paidAtIssuePaisa: null,
      lines: printLines(record.saleItemRows, new Set()),
    };
    return document;
  }

  @Patch("invoices/:sale")
  @RequirePermissions("sale.create", "customer.manage")
  editInvoice(
    @Param("branch") branch: string,
    @Param("sale") saleId: string,
    @Body() body: unknown,
  ) {
    const idValue = parse(id, saleId).toLowerCase();
    const details = parse(invoiceDetails, body);
    return this.run(
      branch,
      async (tx, scope) => {
        await lockKey(tx, `wholesale-invoice:${idValue}`);
        const existing = await this.readInvoiceDocument(tx, scope, idValue);
        const document = { ...existing, details };
        await tx.sale.update({ where: { id: idValue }, data: { wholesaleInvoice: document } });
        await this.audit.record(tx, {
          tenantId: scope.tenantId,
          actorUserId: scope.cashierId,
          action: "WHOLESALE_INVOICE_EDITED",
          entityType: "sale",
          entityId: idValue,
          before: existing.details,
          after: details,
        });
        return document;
      },
      "invoice change",
    );
  }

  @Delete("invoices/:sale")
  @RequirePermissions("sale.create", "customer.manage")
  voidInvoice(@Param("branch") branch: string, @Param("sale") saleId: string) {
    const idValue = parse(id, saleId).toLowerCase();
    return this.run(
      branch,
      async (tx, { tenantId, branchId, cashierId }) => {
        await lockKey(tx, `wholesale-invoice:${idValue}`);
        const where = { tenantId, branchId, id: idValue, saleType: "WHOLESALE" };
        const original = await tx.sale.findFirst({
          where,
          select: {
            customerId: true,
            status: true,
            saleItemRows: { select: { batchId: true, quantity: true } },
          },
        });
        if (!original?.customerId) throw new NotFoundException("Wholesale invoice unavailable");
        if (original.status === "VOID") return { id: idValue };
        const ids = [...new Set(original.saleItemRows.map(({ batchId }) => batchId))];
        if (!ids.length)
          throw new ConflictException("The original invoice has no stock lines to reverse.");
        const locked = await tx.$queryRaw<{ id: string }[]>(Prisma.sql`
        SELECT id FROM stock_batches WHERE tenant_id=${tenantId}::uuid AND branch_id=${branchId}::uuid
        AND id IN (${Prisma.join(ids.map((batchId) => Prisma.sql`${batchId}::uuid`))}) ORDER BY id FOR UPDATE`);
        if (locked.length !== ids.length)
          throw new ConflictException("Original batch unavailable.");
        await lockKey(tx, original.customerId);
        const current = await tx.sale.findFirstOrThrow({
          where,
          include: { _count: { select: { saleReturnRows: true } } },
        });
        if (
          current.status !== "UNPAID" ||
          current.paidPaisa !== 0n ||
          current.returnedPaisa !== 0n ||
          current._count.saleReturnRows ||
          current.fbrStatus !== "NOT_REQUIRED" ||
          current.fbrInvoiceNo
        ) {
          throw new ConflictException(
            "Only unpaid invoices with no returns or FBR posting can be deleted.",
          );
        }
        const rows = Prisma.join(
          original.saleItemRows.map(
            ({ batchId, quantity }) => Prisma.sql`(${batchId}::uuid, ${quantity}::int)`,
          ),
        );
        const restored = await tx.$executeRaw(Prisma.sql`
        UPDATE stock_batches AS b SET quantity=b.quantity+r.quantity
        FROM (SELECT id, sum(quantity)::int AS quantity FROM (VALUES ${rows}) AS items(id, quantity) GROUP BY id) r
        WHERE b.id=r.id AND b.quantity::bigint+r.quantity <= 2147483647`);
        if (restored !== ids.length)
          throw new ConflictException("Stock in the original batch exceeds the quantity limit.");
        await tx.stockMovement.createMany({
          data: original.saleItemRows.map(({ batchId, quantity }) => ({
            tenantId,
            batchId,
            quantity,
            toBranchId: branchId,
            documentId: idValue,
            type: "RETURN",
          })),
        });
        await tx.ledgerEntry.create({
          data: {
            tenantId,
            branchId,
            partyType: "CUSTOMER",
            partyId: original.customerId,
            documentId: idValue,
            type: "INVOICE_VOID",
            debitPaisa: 0n,
            creditPaisa: current.totalPaisa,
          },
        });
        await tx.sale.update({
          where: { id: idValue },
          data: { status: "VOID", returnedPaisa: current.totalPaisa },
        });
        await this.audit.record(tx, {
          tenantId,
          actorUserId: cashierId,
          entityType: "sale",
          entityId: idValue,
          action: "WHOLESALE_INVOICE_VOIDED",
          before: { status: current.status, number: current.number },
          after: { status: "VOID" },
        });
        return { id: idValue };
      },
      "invoice change",
    );
  }

  @Post("checkout")
  commit(@Param("branch") branch: string, @Body() body: unknown) {
    const input = parse(checkout, body);
    const auth = this.context.require();
    return this.run(
      branch,
      async (tx, scope, fbrRequired, wholesaleOnly) => {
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
        const quote = await this.calculate(tx, scope, input.invoice, true, wholesaleOnly);
        if (quote.version !== input.version)
          throw new ConflictException("Pricing or stock changed. Review the updated invoice.");
        if (quote.totalPaisa <= 0n) throw new BadRequestException("Invoice total must be positive");
        const customerId = input.invoice.customerId.toLowerCase();
        const paidPaisa = input.payment === "CASH" ? quote.totalPaisa : 0n;
        const credit = await assertCredit(tx, scope, customerId, quote.totalPaisa - paidPaisa, {
          override: input.overrideCredit,
          canOverride: this.permissions.has(auth.role, "credit.override"),
        });
        const customer = await tx.customer.findFirstOrThrow({
          where: { id: customerId, tenantId },
          select: { name: true, filerStatus: true },
        });
        const { number, fiscalYear } = await this.numbers.allocate(tx, tenantId, auth, {
          branchId,
          docType: "WSALE",
        });
        const issuedAt = new Date();
        const document: WholesaleInvoiceDocument = {
          ...(await documentIdentity(tx, scope)),
          number,
          issuedAt: issuedAt.toISOString(),
          customerName: customer.name,
          details: input.details,
          itemCount: input.invoice.items.length,
          totalPaisa: Number(toJsonSafe(quote.totalPaisa)),
          previousBalancePaisa: Number(toJsonSafe(credit.snapshot.outstandingPaisa)),
          paidAtIssuePaisa: Number(toJsonSafe(paidPaisa)),
          lines: printLines(
            quote.rows,
            new Set(
              input.invoice.items
                .filter((item) => item.warranty)
                .map((item) => item.medicineId.toLowerCase()),
            ),
            quote.packRates,
          ),
        };
        const sale = await tx.sale.create({
          data: {
            ...scope,
            customerId,
            requestId: input.requestId,
            number,
            fiscalYear,
            createdAt: issuedAt,
            wholesaleInvoice: document,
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
        const depletion = Prisma.join(
          quote.rows.map((row) => Prisma.sql`(${row.batchId}::uuid, ${row.quantity}::int)`),
        );
        const updated = await tx.$executeRaw(Prisma.sql`
        UPDATE stock_batches AS batch SET quantity = batch.quantity - picked.quantity
        FROM (VALUES ${depletion}) AS picked(id, quantity)
        WHERE batch.id = picked.id AND batch.tenant_id = ${tenantId}::uuid
          AND batch.branch_id = ${branchId}::uuid AND batch.quantity >= picked.quantity
          AND batch.expiry > ${new Date(today())}`);
        if (updated !== quote.rows.length) throw new ConflictException("Batch unavailable");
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
      },
      "checkout",
    );
  }
}
