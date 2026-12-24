import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  ConflictException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  roundHalfUpDivide,
  sumPaisa,
  toJsonSafe,
  toPaisa,
  wholesaleBoxFactor,
} from "@pharmix/shared";
import { z } from "zod";
import { AuditService } from "../../common/audit/audit.service";
import { RequirePermissions } from "../../common/auth/decorators";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { id, parse } from "../catalog/schema";
import { pickFefo, today } from "../inventory/stock";

type Tx = Prisma.TransactionClient;
const name = z.string().trim().min(1).max(80);
const date = z.string().date();
const bps = z.number().int().min(0).max(10000);
const qty = z.number().int().positive().max(100000);
const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list"), name, source: id.optional(), isDefault: z.boolean() }),
  z.object({ action: z.literal("default"), listId: id }),
  z.object({
    action: z.literal("assign"),
    customerId: id,
    listId: id.nullable(),
    discountBps: bps,
  }),
  z.object({
    action: z.literal("rate"),
    listId: id,
    medicineId: id,
    rate: z
      .string()
      .regex(/^\d{1,9}(\.\d{1,2})?$/)
      .refine((v) => Number(v) > 0, "Enter a positive rate"),
    discountBps: bps,
    effective: date,
  }),
  z.object({
    action: z.literal("scheme"),
    name,
    listId: id,
    medicineId: id,
    buy: qty,
    bonus: qty,
    starts: date,
    ends: date,
    priority: z.number().int().min(0).max(999),
  }),
  z.object({ action: z.literal("toggle"), schemeId: id, enabled: z.boolean() }),
  z.object({ action: z.literal("preview"), customerId: id, medicineId: id, quantity: qty, date }),
]);

export async function loadCustomerWholesaleRates(
  tx: Tx,
  tenantId: string,
  customerId: string,
  at: Date,
  medicineIds?: string[],
) {
  const customer = await tx.customer.findFirst({ where: { tenantId, id: customerId } });
  if (!customer) throw new BadRequestException("Customer unavailable");
  const list = await tx.priceList.findFirst({
    where: {
      tenantId,
      ...(customer.priceListId ? { id: customer.priceListId } : { isDefault: true }),
    },
  });
  const rates = list
    ? await tx.priceListItem.findMany({
        where: {
          tenantId,
          listId: list.id,
          ...(medicineIds && { medicineId: { in: medicineIds } }),
          effective: { lte: at },
        },
        orderBy: { effective: "desc" },
        distinct: ["medicineId"],
        select: { medicineId: true, rate: true, discountBps: true },
      })
    : [];
  return { customer, list, rates };
}

export async function loadWholesalePricing(
  tx: Tx,
  tenantId: string,
  branchId: string,
  { customerId, date, medicineIds }: { customerId: string; date: string; medicineIds: string[] },
) {
  const at = new Date(date);
  const { customer, list, rates } = await loadCustomerWholesaleRates(
    tx,
    tenantId,
    customerId,
    at,
    medicineIds,
  );
  const medicineId = { in: medicineIds };
  const [offers, stock] = await Promise.all([
    list
      ? tx.schemeItem.findMany({
          where: {
            tenantId,
            medicineId,
            scheme: { enabled: true, listId: list.id, starts: { lte: at }, ends: { gte: at } },
          },
          include: { scheme: true },
          orderBy: [{ scheme: { priority: "desc" } }, { schemeId: "asc" }],
        })
      : [],
    tx.stockBatch.findMany({
      where: { tenantId, branchId, medicineId, quantity: { gt: 0 }, expiry: { gt: at } },
    }),
  ]);
  const rateByMedicine = new Map(rates.map((rate) => [rate.medicineId, rate]));
  const stockByMedicine = new Map<string, typeof stock>();
  for (const batch of stock) {
    const batches = stockByMedicine.get(batch.medicineId);
    if (batches) batches.push(batch);
    else stockByMedicine.set(batch.medicineId, [batch]);
  }
  return (
    medicineId: string,
    quantity: number,
    wholePackFactor = 1,
    manualRate?: { paisa: bigint; units: number },
    manualBonusUnits?: number,
  ) => {
    const item = rateByMedicine.get(medicineId);
    const free = (offer: (typeof offers)[number]) =>
      Math.floor((Math.floor(quantity / offer.buy) * offer.bonus) / wholePackFactor) *
      wholePackFactor;
    const offer = offers
      .filter((offer) => offer.medicineId === medicineId && offer.buy <= quantity)
      .sort((a, b) => b.scheme.priority - a.scheme.priority || free(b) - free(a))[0];
    const bonus = manualBonusUnits ?? (offer ? free(offer) : 0);
    const units = quantity + bonus;
    if (units > 2147483647) throw new BadRequestException("Quantity exceeds stock limits");
    const discountBps = Math.max(customer.discountBps, item?.discountBps ?? 0);
    const batches = (stockByMedicine.get(medicineId) ?? []).map((batch) => ({
      ...batch,
      quantity: Math.floor(batch.quantity / wholePackFactor) * wholePackFactor,
    }));
    const available = batches.reduce((n, b) => n + b.quantity, 0);
    const lots = new Map(batches.map((b) => [b.id, b]));
    let remainingPaid = quantity;
    const allocations =
      available >= units
        ? pickFefo(batches, units, date).map((pick) => {
            const batch = lots.get(pick.batchId)!;
            const paidUnits = Math.min(remainingPaid, pick.quantity);
            remainingPaid -= paidUnits;
            if (
              !manualRate &&
              !item &&
              paidUnits > 0 &&
              (batch.tpPaisa <= 0n || batch.packSize <= 0)
            ) {
              throw new BadRequestException(
                `Batch ${batch.batchNo} has no usable trade price. Set a medicine rate or receive stock with a trade price.`,
              );
            }
            const ratePaisa =
              manualRate?.paisa ?? item?.rate ?? (paidUnits > 0 ? batch.tpPaisa : 0n);
            const rateUnits = manualRate?.units ?? (item || paidUnits === 0 ? 1 : batch.packSize);
            return {
              batch,
              quantity: pick.quantity,
              paidUnits,
              ratePaisa,
              rateUnits,
              gross: roundHalfUpDivide(ratePaisa * BigInt(paidUnits), BigInt(rateUnits)),
              cost: roundHalfUpDivide(
                batch.packCostPaisa * BigInt(pick.quantity),
                BigInt(batch.packSize),
              ),
            };
          })
        : null;
    const gross = manualRate
      ? roundHalfUpDivide(manualRate.paisa * BigInt(quantity), BigInt(manualRate.units))
      : item
        ? item.rate * BigInt(quantity)
        : allocations && sumPaisa(allocations.map((pick) => pick.gross));
    const discount = gross === null ? null : roundHalfUpDivide(gross * BigInt(discountBps), 10000n);
    const total = gross === null || discount === null ? null : gross - discount;
    const cost = allocations?.reduce((sum, pick) => sum + pick.cost, 0n) ?? null;
    return {
      list: manualRate ? "Manual rate" : item && list ? list.name : "Stock trade price",
      listId: !manualRate && item ? list?.id : undefined,
      source: item ? ("PRICE_LIST" as const) : ("STOCK" as const),
      allocations,
      rate: gross === null ? null : roundHalfUpDivide(gross, BigInt(quantity)),
      gross,
      discountBps,
      discount,
      scheme: manualBonusUnits === undefined ? (offer?.scheme.name ?? null) : null,
      quantity,
      bonus,
      units,
      total,
      available,
      cost,
      margin: cost === null || total === null ? null : total - cost,
    };
  };
}

export async function wholesaleQuote(
  tx: Tx,
  tenantId: string,
  branchId: string,
  {
    customerId,
    medicineId,
    quantity,
    date,
  }: Extract<z.infer<typeof action>, { action: "preview" }>,
  wholePackFactor = 1,
) {
  const quote = await loadWholesalePricing(tx, tenantId, branchId, {
    customerId,
    date,
    medicineIds: [medicineId],
  });
  return quote(medicineId, quantity, wholePackFactor);
}

@Controller("pricing/:branch")
@RequirePermissions("pricing.manage")
export class PricingController {
  constructor(
    private db: PrismaService,
    private context: TenantContext,
    private audit: AuditService,
  ) {}
  private run<T>(
    branch: string,
    work: (tx: Tx, tenantId: string, wholesale: boolean) => Promise<T>,
  ) {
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
        select: { tenant: { select: { businessType: true } } },
      });
      if (!location) throw new ForbiddenException("Branch unavailable");
      return toJsonSafe(await work(tx, tenantId, location.tenant.businessType === "WHOLESALE"));
    });
  }
  @Get()
  read(@Param("branch") branch: string) {
    return this.run(branch, async (tx, tenantId) => ({
      today: today(),
      lists: await tx.priceList.findMany({ where: { tenantId }, orderBy: { name: "asc" } }),
      customers: await tx.customer.findMany({
        where: { tenantId },
        select: { id: true, name: true, phone: true, discountBps: true, priceListId: true },
        orderBy: { name: "asc" },
      }),
      medicines: await tx.medicine.findMany({
        where: { tenantId },
        select: {
          id: true,
          brand: true,
          generic: true,
          formula: true,
          strength: true,
          form: true,
          unit: true,
          units: { select: { name: true, factor: true } },
          pricePaisa: true,
          barcode: true,
          manufacturer: { select: { name: true } },
        },
        orderBy: { brand: "asc" },
      }),
      rates: await tx.priceListItem.findMany({
        where: { tenantId },
        orderBy: { effective: "desc" },
      }),
      schemes: await tx.scheme.findMany({
        where: { tenantId },
        include: { items: true },
        orderBy: { priority: "desc" },
      }),
      history: await tx.auditLog.findMany({
        where: { tenantId, entityType: "Pricing" },
        orderBy: { createdAt: "desc" },
        take: 100,
        select: {
          id: true,
          action: true,
          createdAt: true,
          actor: { select: { fullName: true } },
          before: true,
          after: true,
        },
      }),
    }));
  }

  @Post()
  async write(@Param("branch") branch: string, @Body() body: unknown) {
    const a = parse(action, body);
    try {
      return await this.run(branch, async (tx, tenantId, wholesale) => {
        let factor = 1;
        if ("medicineId" in a) {
          const medicine = await tx.medicine.findFirst({
            where: { tenantId, id: a.medicineId },
            select: { unit: true, units: { select: { name: true, factor: true } } },
          });
          if (!medicine) throw new BadRequestException("Unknown medicine");
          if (wholesale) {
            const boxes = wholesaleBoxFactor(medicine.unit, medicine.units);
            if (!boxes) throw new BadRequestException("Set up a Box conversion in Medicines first");
            factor = boxes;
          }
        }
        const baseQuantity = (quantity: number) => {
          const converted = quantity * factor;
          if (converted > 2147483647)
            throw new BadRequestException("Quantity exceeds stock limits");
          return converted;
        };
        if (a.action === "preview") {
          const {
            allocations: _allocations,
            listId: _listId,
            ...preview
          } = await wholesaleQuote(
            tx,
            tenantId,
            branch,
            { ...a, quantity: baseQuantity(a.quantity) },
            factor,
          );
          if (!wholesale) return preview;
          return {
            ...preview,
            quantity: a.quantity,
            rate:
              preview.gross === null ? null : roundHalfUpDivide(preview.gross, BigInt(a.quantity)),
            bonus: preview.bonus / factor,
            units: preview.units / factor,
            available: preview.available / factor,
          };
        }
        let key: string;
        let before: Prisma.InputJsonValue | undefined;
        if (
          "listId" in a &&
          a.listId &&
          !(await tx.priceList.findFirst({ where: { tenantId, id: a.listId } }))
        )
          throw new BadRequestException("Unknown list");
        switch (a.action) {
          case "list": {
            if (a.source && !(await tx.priceList.findFirst({ where: { tenantId, id: a.source } })))
              throw new BadRequestException("Unknown source");
            if (a.isDefault)
              await tx.priceList.updateMany({
                where: { tenantId, isDefault: true },
                data: { isDefault: false },
              });
            key = (
              await tx.priceList.create({
                data: { name: a.name, isDefault: a.isDefault, tenantId },
              })
            ).id;
            if (a.source)
              await tx.$executeRaw`INSERT INTO price_list_items(tenant_id,list_id,medicine_id,effective,rate,discount_bps) SELECT tenant_id,${key}::uuid,medicine_id,effective,rate,discount_bps FROM price_list_items WHERE tenant_id=${tenantId}::uuid AND list_id=${a.source}::uuid`;
            break;
          }
          case "default":
            key = a.listId;
            await tx.priceList.updateMany({
              where: { tenantId, isDefault: true },
              data: { isDefault: false },
            });
            await tx.priceList.update({ where: { id: key, tenantId }, data: { isDefault: true } });
            break;
          case "assign": {
            key = a.customerId;
            const old = await tx.customer.findFirst({
              where: { tenantId, id: key },
              select: { priceListId: true, discountBps: true },
            });
            if (!old) throw new BadRequestException("Unknown customer");
            before = old;
            await tx.customer.update({
              where: { id: key, tenantId },
              data: { priceListId: a.listId, discountBps: a.discountBps },
            });
            break;
          }
          case "rate": {
            key = a.listId;
            const identity = {
              tenantId,
              listId: key,
              medicineId: a.medicineId,
              effective: new Date(a.effective),
            };
            const where = { tenantId_listId_medicineId_effective: identity };
            const old = await tx.priceListItem.findUnique({ where });
            if (old) before = { ratePaisa: Number(old.rate), discountBps: old.discountBps };
            const packRate = toPaisa(a.rate);
            if (packRate % BigInt(factor)) {
              throw new BadRequestException(
                "This legacy conversion cannot store that exact box rate. Use the GRN trade price for exact pricing.",
              );
            }
            const values = { rate: packRate / BigInt(factor), discountBps: a.discountBps };
            await tx.priceListItem.upsert({
              where,
              create: { ...identity, ...values },
              update: values,
            });
            break;
          }
          case "scheme": {
            if (a.ends < a.starts)
              throw new BadRequestException("End date must be on or after start date");
            key = (
              await tx.scheme.create({
                data: {
                  tenantId,
                  listId: a.listId,
                  name: a.name,
                  priority: a.priority,
                  starts: new Date(a.starts),
                  ends: new Date(a.ends),
                },
              })
            ).id;
            await tx.schemeItem.create({
              data: {
                tenantId,
                schemeId: key,
                medicineId: a.medicineId,
                buy: baseQuantity(a.buy),
                bonus: baseQuantity(a.bonus),
              },
            });
            break;
          }
          case "toggle": {
            key = a.schemeId;
            const updated = await tx.scheme.updateMany({
              where: { tenantId, id: key },
              data: { enabled: a.enabled },
            });
            if (!updated.count) throw new BadRequestException("Unknown scheme");
            break;
          }
        }
        await this.audit.record(tx, {
          tenantId,
          actorUserId: this.context.require().userId,
          entityType: "Pricing",
          entityId: key,
          action: "pricing." + a.action,
          before,
          after: { ...a },
        });
        return { id: key };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002")
        throw new ConflictException("Price list name or default already in use");
      throw error;
    }
  }
}
