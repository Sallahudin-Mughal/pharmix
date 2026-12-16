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
import { roundHalfUpDivide, toJsonSafe, toPaisa } from "@pharmix/shared";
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

export async function wholesaleQuote(
  tx: Tx,
  tenantId: string,
  branchId: string,
  input: Extract<z.infer<typeof action>, { action: "preview" }>,
) {
  const { customerId, medicineId, quantity, date } = input;
  const at = new Date(date);
  const customer = await tx.customer.findFirst({ where: { tenantId, id: customerId } });
  if (!customer) throw new BadRequestException("Customer unavailable");
  const list = await tx.priceList.findFirst({
    where: {
      tenantId,
      ...(customer.priceListId ? { id: customer.priceListId } : { isDefault: true }),
    },
  });
  if (!list) throw new BadRequestException("Assign a price list or set a default first");
  const listId = list.id;
  const item = await tx.priceListItem.findFirst({
    where: { tenantId, listId, medicineId, effective: { lte: at } },
    orderBy: { effective: "desc" },
  });
  if (!item)
    throw new BadRequestException("No effective rate in " + list.name + " for this medicine");
  const offers = await tx.schemeItem.findMany({
    where: {
      tenantId,
      medicineId,
      buy: { lte: quantity },
      scheme: { enabled: true, listId, starts: { lte: at }, ends: { gte: at } },
    },
    include: { scheme: true },
    orderBy: [{ scheme: { priority: "desc" } }, { schemeId: "asc" }],
  });
  const free = (offer: (typeof offers)[number]) => Math.floor(quantity / offer.buy) * offer.bonus;
  const offer = offers.sort(
    (a, b) => b.scheme.priority - a.scheme.priority || free(b) - free(a),
  )[0];
  const bonus = offer ? free(offer) : 0;
  const units = quantity + bonus;
  if (units > 2147483647) throw new BadRequestException("Quantity exceeds stock limits");
  const discountBps = Math.max(customer.discountBps, item.discountBps);
  const gross = item.rate * BigInt(quantity);
  const discount = roundHalfUpDivide(gross * BigInt(discountBps), 10000n);
  const total = gross - discount;
  const batches = await tx.stockBatch.findMany({
    where: { tenantId, branchId, medicineId, quantity: { gt: 0 }, expiry: { gt: at } },
  });
  const available = batches.reduce((n, b) => n + b.quantity, 0);
  const lots = new Map(batches.map((b) => [b.id, b]));
  const allocations =
    available >= units
      ? pickFefo(batches, units, date).map((pick) => {
          const batch = lots.get(pick.batchId)!;
          return {
            batch,
            quantity: pick.quantity,
            cost: roundHalfUpDivide(
              batch.packCostPaisa * BigInt(pick.quantity),
              BigInt(batch.packSize),
            ),
          };
        })
      : null;
  const cost = allocations?.reduce((sum, pick) => sum + pick.cost, 0n) ?? null;
  return {
    list: list.name,
    listId,
    allocations,
    rate: item.rate,
    discountBps,
    discount,
    scheme: offer?.scheme.name ?? null,
    quantity,
    bonus,
    units,
    total,
    available,
    cost,
    margin: cost === null ? null : total - cost,
  };
}

@Controller("pricing/:branch")
@RequirePermissions("pricing.manage")
export class PricingController {
  constructor(
    private db: PrismaService,
    private context: TenantContext,
    private audit: AuditService,
  ) {}
  private run<T>(branch: string, work: (tx: Tx, tenantId: string) => Promise<T>) {
    const { tenantId, userId, role } = this.context.require();
    const branchId = parse(id, branch);
    return this.db.withTenant(tenantId, async (tx) => {
      if (
        !(await tx.branch.findFirst({
          where: {
            id: branchId,
            tenantId,
            isActive: true,
            userAccess: ["OWNER", "MANAGER", "SUPER_ADMIN"].includes(role)
              ? undefined
              : { some: { userId } },
          },
        }))
      )
        throw new ForbiddenException("Branch unavailable");
      return toJsonSafe(await work(tx, tenantId));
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
      return await this.run(branch, async (tx, tenantId) => {
        if (a.action === "preview") {
          const {
            allocations: _allocations,
            listId: _listId,
            ...preview
          } = await wholesaleQuote(tx, tenantId, branch, a);
          return preview;
        }
        let key: string;
        let before: Prisma.InputJsonValue | undefined;
        if (
          "listId" in a &&
          a.listId &&
          !(await tx.priceList.findFirst({ where: { tenantId, id: a.listId } }))
        )
          throw new BadRequestException("Unknown list");
        if (
          "medicineId" in a &&
          !(await tx.medicine.findFirst({ where: { tenantId, id: a.medicineId } }))
        )
          throw new BadRequestException("Unknown medicine");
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
            const values = { rate: toPaisa(a.rate), discountBps: a.discountBps };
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
                buy: a.buy,
                bonus: a.bonus,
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
