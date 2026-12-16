import { FileInterceptor } from "@nestjs/platform-express";
import { PrescriptionFiles, maxBytes, type Upload } from "./prescriptions";
import {
  account,
  collect,
  currentShift,
  lockKey,
  customer,
  customerInput,
  postCustomerSale,
  recovery,
  returnInput,
  returnSale,
  shiftInput,
  shifts,
  status,
} from "./accounts";
import {
  Header,
  UploadedFile,
  UseInterceptors,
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
import { createHash, randomUUID } from "node:crypto";
import { sumPaisa, toJsonSafe } from "@pharmix/shared";
import { z } from "zod";
import { RequirePermissions } from "../../common/auth/decorators";
import { PermissionsService } from "../../common/auth/permissions.service";
import { AuditService } from "../../common/audit/audit.service";
import { FeaturesService } from "../../common/features/features.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { DocumentModule } from "../document/document.module";
import { DocumentSequenceService } from "../document/document-sequence.service";
import { id, parse } from "../catalog/schema";
import { assertCredit, creditSnapshot } from "../customer/credit";
import { today } from "../inventory/stock";
import { cartSchema, priceCart, type Cart } from "./pricing";
import { WholesaleController } from "./wholesale";

const checkout = z.object({
  cart: cartSchema,
  requestId: id,
  heldId: id.optional(),
  version: z.string().length(64),
  overrideCredit: z.boolean().default(false),
  payments: z
    .array(
      z.object({
        method: z.enum(["CASH", "CARD", "WALLET"]),
        amountPaisa: z.number().int().positive().safe(),
      }),
    )
    .max(3),
});
type Tx = Prisma.TransactionClient;
type Scope = { tenantId: string; branchId: string; cashierId: string };
const allBranches: UserRole[] = ["OWNER", "MANAGER", "SUPER_ADMIN"];
const product = {
  id: true,
  brand: true,
  generic: true,
  strength: true,
  form: true,
  barcode: true,
  unit: true,
  pricePaisa: true,
  controlled: true,
  prescriptionRequired: true,
  units: { select: { name: true, factor: true }, orderBy: { factor: "asc" } },
} as const;
function versionOf(value: unknown) {
  return createHash("sha256")
    .update(JSON.stringify(toJsonSafe(value)))
    .digest("hex");
}

@Controller("pos/:branch")
@RequirePermissions("sale.create")
class PosController {
  constructor(
    private readonly db: PrismaService,
    private readonly context: TenantContext,
    private readonly permissions: PermissionsService,
    private readonly features: FeaturesService,
    private readonly audit: AuditService,
    private readonly numbers: DocumentSequenceService,
    private readonly files: PrescriptionFiles,
  ) {}
  private run<T>(
    branch: string,
    work: (tx: Tx, scope: Scope, fbr: boolean, prescriptions: boolean) => Promise<T>,
  ) {
    const auth = this.context.require();
    const { tenantId, userId, role } = auth;
    const branchId = parse(id, branch);
    return this.db.withTenant(tenantId, async (tx) => {
      const location = await tx.branch.findFirst({
        where: {
          id: branchId,
          isActive: true,
          userAccess: allBranches.includes(role) ? undefined : { some: { userId } },
        },
        select: { tenant: { select: { businessType: true, fbrIntegrationRequired: true } } },
      });
      const flags =
        location && (await this.features.read(tx, tenantId, location.tenant.businessType));
      if (!location || !flags?.["retail.pos"])
        throw new ForbiddenException("Retail POS unavailable for this branch");
      return toJsonSafe(
        await work(
          tx,
          { tenantId, branchId, cashierId: userId },
          location.tenant.fbrIntegrationRequired,
          flags.prescriptions,
        ),
      );
    });
  }
  @Get("customers")
  customers(@Param("branch") branch: string) {
    return this.run(branch, (tx) =>
      tx.customer.findMany({
        orderBy: [{ name: "asc" }, { id: "asc" }],
        select: { id: true, name: true, phone: true, filerStatus: true },
      }),
    );
  }
  @Post("customers")
  createCustomer(@Param("branch") branch: string, @Body() input: unknown) {
    const data = parse(customerInput, input);
    return this.run(branch, (tx, { tenantId }) =>
      tx.customer.create({
        data: { ...data, tenantId },
        select: { id: true, name: true, phone: true, filerStatus: true },
      }),
    );
  }
  @Get("customers/:customer")
  ledger(@Param("branch") branch: string, @Param("customer") key: string) {
    return this.run(branch, (tx, scope) => account(tx, scope, parse(id, key)));
  }
  @Post("collect")
  recover(@Param("branch") branch: string, @Body() input: unknown) {
    const data = parse(recovery, input);
    return this.run(branch, (tx, scope) => collect(tx, scope, data));
  }
  @Get("shifts")
  report(@Param("branch") branch: string) {
    return this.run(branch, (tx, scope) => shifts(tx, scope));
  }
  @Post("shifts")
  changeShift(@Param("branch") branch: string, @Body() input: unknown) {
    const data = parse(shiftInput, input);
    return this.run(branch, (tx, scope) => shifts(tx, scope, data));
  }
  @Post("returns")
  refund(@Param("branch") branch: string, @Body() input: unknown) {
    const data = parse(returnInput, input);
    return this.run(branch, (tx, scope) =>
      returnSale(tx, scope, data, () =>
        this.numbers.allocate(tx, scope.tenantId, this.context.require(), {
          branchId: scope.branchId,
          docType: "CREDIT_NOTE",
        }),
      ),
    );
  }
  @Post("receipts/:sale/prescriptions")
  @UseInterceptors(
    FileInterceptor("image", { limits: { fileSize: maxBytes, files: 1, fields: 0 } }),
  )
  async upload(
    @Param("branch") branch: string,
    @Param("sale") key: string,
    @UploadedFile() file?: Upload,
  ) {
    const saleId = parse(id, key);
    const tenantId = this.context.requireTenantId();
    const rxId = randomUUID();
    let written = false;
    try {
      return await this.run(branch, async (tx, scope, _fbr, enabled) => {
        if (!enabled) throw new ForbiddenException("Prescriptions disabled");
        if (!(await tx.sale.findFirst({ where: { id: saleId, ...scope, saleType: "RETAIL" } })))
          throw new NotFoundException("Receipt unavailable");
        const bytes = await this.files.clean(file);
        await this.files.save(tenantId, rxId, bytes);
        written = true;
        return tx.prescription.create({
          data: { id: rxId, saleId, tenantId },
          select: { id: true },
        });
      });
    } catch (e) {
      if (written) await this.files.remove(tenantId, rxId);
      throw e;
    }
  }
  @Header("Cache-Control", "private, no-store")
  @Get("prescriptions/:image")
  image(@Param("branch") branch: string, @Param("image") key: string) {
    const imageId = parse(id, key);
    return this.run(branch, async (tx, scope, _fbr, enabled) => {
      if (!enabled) throw new ForbiddenException("Prescriptions disabled");
      const row = await tx.prescription.findFirst({
        where: { id: imageId, sale: { ...scope, saleType: "RETAIL" } },
      });
      if (!row) throw new NotFoundException("Prescription unavailable");
      return this.files.load(scope.tenantId, row.id);
    });
  }
  @Get("receipts")
  receipts(@Param("branch") branch: string, @Query("q") query?: string) {
    const q = parse(z.string().trim().max(100), query ?? "");
    return this.run(branch, (tx, scope) =>
      tx.sale.findMany({
        where: {
          ...scope,
          saleType: "RETAIL",
          number: q ? { contains: q, mode: "insensitive" } : undefined,
        },
        select: { id: true, number: true, createdAt: true, totalPaisa: true },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
      }),
    );
  }

  @Get("receipts/:sale")
  receipt(@Param("branch") branch: string, @Param("sale") sale: string) {
    const saleId = parse(id, sale);
    return this.run(branch, async (tx, scope, _fbr, enabled) => {
      const receipt = await tx.sale.findFirst({
        where: { ...scope, id: saleId, saleType: "RETAIL" },
        select: {
          number: true,
          fiscalYear: true,
          createdAt: true,
          fbrInvoiceNo: true,
          customer: { select: { name: true } },
          paidPaisa: true,
          returnedPaisa: true,
          status: true,
          prescriptionRows: enabled ? { select: { id: true } } : false,
          saleReturnRows: {
            select: {
              saleItemId: true,
              quantity: true,
              number: true,
              amountPaisa: true,
              refundPaisa: true,
              method: true,
            },
            orderBy: { createdAt: "asc" },
          },
          subtotalPaisa: true,
          discountPaisa: true,
          taxPaisa: true,
          roundOffPaisa: true,
          totalPaisa: true,
          saleItemRows: {
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            select: {
              id: true,
              label: true,
              batchNo: true,
              expiry: true,
              quantity: true,
              unit: true,
              factor: true,
              unitPricePaisa: true,
              discountPaisa: true,
              taxPaisa: true,
              lineTotalPaisa: true,
            },
          },
          salePaymentRows: { select: { method: true, amountPaisa: true } },
        },
      });
      if (!receipt) throw new NotFoundException("Receipt unavailable");
      return receipt;
    });
  }

  @Get("products")
  search(
    @Param("branch") branch: string,
    @Query("q") query: unknown,
    @Query("form") filter?: string,
    @Query("page") page?: string,
  ) {
    const form = parse(z.string().max(120).optional(), filter);
    const offset = parse(z.coerce.number().int().min(0).max(100000), page ?? 0) * 30;
    const q = parse(z.string().trim().max(120), query);
    return this.run(branch, async (tx, { branchId }) => {
      const match = { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
      const select = {
        ...product,
        stockBatchRows: {
          where: { branchId, quantity: { gt: 0 }, expiry: { gt: new Date(today()) } },
          orderBy: { expiry: "asc" },
          select: { id: true, batchNo: true, expiry: true, quantity: true },
        },
      } as const;
      const exact = q
        ? await tx.medicine.findFirst({ where: { barcode: q, form: form || undefined }, select })
        : null;
      if (exact) return [exact];
      return tx.medicine.findMany({
        where: {
          form: form || undefined,
          OR: [{ brand: match }, { generic: match }, { formula: match }, { barcode: match }],
        },
        select,
        orderBy: [{ brand: "asc" }, { id: "asc" }],
        skip: offset,
        take: page === undefined ? 30 : 31,
      });
    });
  }
  @Get("forms")
  forms(@Param("branch") branch: string) {
    return this.run(branch, async (tx) => {
      const rows = await tx.medicine.groupBy({ by: ["form"], orderBy: { form: "asc" } });
      return rows.map((row) => row.form);
    });
  }
  @Get("held")
  held(@Param("branch") branch: string) {
    return this.run(branch, async (tx, scope) => {
      const rows = await tx.heldBill.findMany({ where: scope, orderBy: { createdAt: "desc" } });
      return rows.map((r) => ({
        id: r.id,
        createdAt: r.createdAt,
        count: parse(cartSchema, r.cart).items.length,
      }));
    });
  }
  @Post("hold")
  hold(@Param("branch") branch: string, @Body() input: unknown) {
    const { cart, heldId } = parse(z.object({ cart: cartSchema, heldId: id.optional() }), input);
    return this.run(branch, async (tx, scope) => {
      const ids = [...new Set(cart.items.map((i) => i.medicineId))];
      if ((await tx.medicine.count({ where: { id: { in: ids } } })) !== ids.length)
        throw new BadRequestException("Unknown product");
      if (heldId) {
        const changed = await tx.heldBill.updateMany({
          where: { ...scope, id: heldId },
          data: { cart },
        });
        if (!changed.count) throw new ConflictException("Held bill no longer available");
        return { id: heldId };
      }
      return tx.heldBill.create({ data: { ...scope, cart }, select: { id: true } });
    });
  }
  @Get("held/:id")
  resume(@Param("branch") branch: string, @Param("id") key: string) {
    return this.run(branch, async (tx, scope) => {
      const row = await tx.heldBill.findFirst({ where: { ...scope, id: parse(id, key) } });
      if (!row) throw new ConflictException("Held bill no longer available");
      const cart = parse(cartSchema, row.cart);
      const products = await tx.medicine.findMany({
        where: { id: { in: cart.items.map((i) => i.medicineId) } },
        select: {
          ...product,
          stockBatchRows: {
            where: {
              branchId: scope.branchId,
              quantity: { gt: 0 },
              expiry: { gt: new Date(today()) },
            },
            select: { id: true, batchNo: true, quantity: true, expiry: true },
            orderBy: { expiry: "asc" },
          },
        },
      });
      return {
        cart,
        products,
        customerName: cart.customerId ? (await customer(tx, cart.customerId)).name : undefined,
      };
    });
  }
  private async calculate(tx: Tx, scope: Scope, cart: Cart, lock: boolean) {
    if (cart.customerId && (await customer(tx, cart.customerId)).filerStatus !== cart.buyerType)
      throw new BadRequestException("Customer tax status changed. Select customer again.");
    const ids = [...new Set(cart.items.map((i) => i.medicineId))];
    const date = today();
    const when = new Date(date);
    if (lock) {
      const values = Prisma.join(ids.map((v) => Prisma.sql`${v}::uuid`));
      await tx.$queryRaw(
        Prisma.sql`SELECT id FROM stock_batches WHERE tenant_id=${scope.tenantId}::uuid AND branch_id=${scope.branchId}::uuid AND medicine_id IN (${values}) AND quantity>0 AND expiry>${when} ORDER BY id FOR UPDATE`,
      );
    }
    const products = await tx.medicine.findMany({
      where: { id: { in: ids } },
      include: { units: true },
    });
    const lots = await tx.stockBatch.findMany({
      where: {
        branchId: scope.branchId,
        medicineId: { in: ids },
        quantity: { gt: 0 },
        expiry: { gt: when },
      },
    });
    const rules = await tx.taxRule.findMany({
      where: {
        taxCategoryId: { in: products.map((m) => m.taxCategoryId) },
        buyerType: { in: ["ANY", cart.buyerType] },
        validFrom: { lte: when },
        OR: [{ validTo: null }, { validTo: { gte: when } }],
      },
      orderBy: [{ code: "asc" }, { id: "asc" }],
    });
    const canDiscount = this.permissions.has(this.context.require().role, "sale.discount.above_10");
    const { items, ...totals } = priceCart(cart, products, lots, rules, date, canDiscount);
    const preview = {
      ...totals,
      items: items.map(
        ({ index, batchNo, expiry, quantity, lineTotalPaisa, taxPaisa, batchId }) => ({
          index,
          batchNo,
          expiry,
          quantity,
          lineTotalPaisa,
          taxPaisa,
          batchId,
        }),
      ),
    };
    return { items, totals, preview, version: versionOf({ cart, preview }) };
  }
  @Post("quote")
  quote(@Param("branch") branch: string, @Body() input: unknown) {
    const cart = parse(cartSchema, input);
    return this.run(branch, async (tx, scope) => {
      const { preview, version } = await this.calculate(tx, scope, cart, false);
      const canOverride = this.permissions.has(this.context.require().role, "credit.override");
      const credit = cart.customerId
        ? { ...(await creditSnapshot(tx, scope, cart.customerId)), canOverride }
        : null;
      return { ...preview, version, credit };
    });
  }

  @Post("checkout")
  commit(@Param("branch") branch: string, @Body() input: unknown) {
    const { requestId, heldId, cart, version, payments, overrideCredit } = parse(checkout, input);
    const auth = this.context.require();
    return this.run(branch, async (tx, scope, fbr) => {
      const { tenantId, branchId } = scope;
      await tx.$queryRaw(
        Prisma.sql`SELECT pg_advisory_xact_lock(hashtextextended(${requestId},0))::text`,
      );
      const select = {
        id: true,
        number: true,
        fiscalYear: true,
        totalPaisa: true,
        fbrStatus: true,
      };
      const prior = await tx.sale.findFirst({ where: { ...scope, requestId }, select });
      if (prior) return prior;
      const shift = await currentShift(tx, scope);
      if (heldId && !(await tx.heldBill.deleteMany({ where: { ...scope, id: heldId } })).count)
        throw new ConflictException("Held bill has already been checked out");
      const quote = await this.calculate(tx, scope, cart, true);
      if (version !== quote.version)
        throw new ConflictException("Price or stock changed. Refresh the bill before checkout.");
      const { totalPaisa } = quote.totals;
      const paidPaisa = sumPaisa(payments.map((p) => BigInt(p.amountPaisa)));
      if (
        totalPaisa <= 0n ||
        new Set(payments.map((p) => p.method)).size !== payments.length ||
        paidPaisa > totalPaisa ||
        (!cart.customerId && paidPaisa !== totalPaisa)
      )
        throw new BadRequestException("Check payments. Credit requires a registered customer.");
      if (cart.customerId) {
        await lockKey(tx, cart.customerId.toLowerCase());
        const credit = await assertCredit(tx, scope, cart.customerId, totalPaisa - paidPaisa, {
          override: overrideCredit,
          canOverride: this.permissions.has(auth.role, "credit.override"),
        });
        if (credit.overridden)
          await this.audit.record(tx, {
            tenantId,
            actorUserId: auth.userId,
            action: "CREDIT_OVERRIDE",
            entityType: "customer",
            entityId: cart.customerId,
            after: {
              branchId,
              creditPaisa: (totalPaisa - paidPaisa).toString(),
              reasons: credit.overrideReasons,
            },
          });
      }
      const { number, fiscalYear } = await this.numbers.allocate(tx, tenantId, auth, {
        branchId,
        docType: "SALE",
      });
      const sale = await tx.sale.create({
        data: {
          ...scope,
          ...quote.totals,
          customerId: cart.customerId,
          shiftId: shift.id,
          paidPaisa,
          status: status(totalPaisa, paidPaisa),
          number,
          fiscalYear,
          requestId,
          saleType: "RETAIL",
          buyerType: cart.buyerType,
          isOffline: false,
          fbrStatus: fbr ? "PENDING" : "NOT_REQUIRED",
        },
        select,
      });
      const saleId = sale.id;
      const rows = quote.items.map((item) => ({ ...item, id: randomUUID(), tenantId, saleId }));
      await tx.saleItem.createMany({
        data: rows.map(({ index: _index, taxes: _taxes, ...line }) => line),
      });
      const taxes = rows.flatMap((r) =>
        r.taxes.map((t) => ({ ...t, tenantId, saleId, saleItemId: r.id })),
      );
      if (taxes.length) await tx.saleTax.createMany({ data: taxes });
      if (cart.customerId)
        await postCustomerSale(tx, scope, cart.customerId, saleId, totalPaisa, payments);
      if (payments.length)
        await tx.salePayment.createMany({
          data: payments.map((p) => ({
            ...p,
            tenantId,
            saleId,
            amountPaisa: BigInt(p.amountPaisa),
          })),
        });
      const deductions = new Map<string, number>();
      for (const row of rows)
        deductions.set(row.batchId, (deductions.get(row.batchId) ?? 0) + row.quantity);
      for (const [id, quantity] of deductions) {
        const result = await tx.stockBatch.updateMany({
          where: { id, branchId, quantity: { gte: quantity }, expiry: { gt: new Date(today()) } },
          data: { quantity: { decrement: quantity } },
        });
        if (!result.count) throw new ConflictException("Batch unavailable");
      }
      await tx.stockMovement.createMany({
        data: rows.map((r) => ({
          tenantId,
          batchId: r.batchId,
          type: "SALE",
          fromBranchId: branchId,
          quantity: r.quantity,
          documentId: saleId,
        })),
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        entityType: "sale",
        entityId: saleId,
        action: "RETAIL_SALE",
        after: { number, branchId, totalPaisa: String(totalPaisa) },
      });
      return sale;
    });
  }
}
@Module({
  imports: [DocumentModule],
  controllers: [PosController, WholesaleController],
  providers: [PrescriptionFiles],
})
export class PosModule {}
