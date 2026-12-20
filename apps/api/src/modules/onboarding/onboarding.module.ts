import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Module,
  Param,
  Post,
} from "@nestjs/common";
import { toPaisa, wholesaleBoxFactor } from "@pharmix/shared";
import { z } from "zod";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { id, parse } from "../catalog/schema";
import { today } from "../inventory/stock";
import { Platform } from "./platform";
import { AuthModule } from "../auth/auth.module";

const text = z.string().trim().min(1).max(120);
const money = z
  .string()
  .trim()
  .regex(/^\d{1,8}(\.\d{1,2})?$/, "Use rupees with up to two decimals")
  .transform((v) => toPaisa(v));
const positive = money.refine((v) => v > 0n, "Must be positive");
const stock = z
  .object({
    barcode: text,
    batch: text,
    expiry: z
      .string()
      .date()
      .refine((v) => v > today(), "Expiry must be in the future"),
    units: z.coerce.number().int().min(1).max(100000000),
    stockUnit: z.enum(["Box", "Carton"]).optional(),
    packSize: z.coerce.number().int().min(1).max(10000),
    cost: positive,
    mrp: positive,
    trade: positive.optional(),
  })
  .strict();
const party = z.object({ name: text, phone: z.string().trim().max(40), balance: money }).strict();
const command = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("business"), name: text.min(2) }),
  z.object({ kind: z.literal("stock"), rows: z.array(stock).min(1).max(500) }),
  z.object({ kind: z.enum(["customers", "suppliers"]), rows: z.array(party).min(1).max(500) }),
  z.object({ kind: z.literal("complete"), verified: z.literal(true) }),
]);

@Controller("onboarding")
class Onboarding {
  constructor(
    private db: PrismaService,
    private context: TenantContext,
  ) {}
  private async owner() {
    const auth = this.context.require();
    if (
      auth.role !== "OWNER" ||
      !(await this.db.db.user.findFirst({
        where: { id: auth.userId, role: "OWNER", status: "ACTIVE" },
        select: { id: true },
      }))
    )
      throw new ForbiddenException("Only the pharmacy owner can manage setup");
    return auth;
  }
  @Get(":branch")
  async status(@Param("branch") raw: string) {
    const { tenantId } = await this.owner();
    const branchId = parse(id, raw);
    return this.db.withTenant(tenantId, async (tx) => ({
      history: await tx.auditLog.findMany({
        where: { entityId: branchId, entityType: "Setup" },
        select: { action: true, createdAt: true, after: true },
        orderBy: { createdAt: "desc" },
      }),
      access: await tx.auditLog.findMany({
        where: { entityType: "Platform" },
        select: { action: true, createdAt: true, after: true },
        orderBy: { createdAt: "desc" },
        take: 100,
      }),
      sales: await tx.sale.count({ where: { branchId } }),
    }));
  }
  @Post(":branch")
  async save(@Param("branch") raw: string, @Body() body: unknown) {
    const { tenantId, userId } = await this.owner();
    const branchId = parse(id, raw);
    const c = parse(command, body);
    return this.db.withTenant(tenantId, async (tx) => {
      const locked =
        await tx.$queryRaw`SELECT id FROM tenants WHERE id=${tenantId}::uuid FOR UPDATE`;
      if (
        !Array.isArray(locked) ||
        !locked.length ||
        !(await tx.branch.findFirst({ where: { id: branchId, isActive: true } }))
      )
        throw new BadRequestException("Choose an active branch");
      const target = { entityId: branchId, entityType: "Setup" };
      if (await tx.auditLog.findFirst({ where: { ...target, action: "setup.complete" } }))
        throw new BadRequestException("Setup already completed");
      let total = 0n;
      if (c.kind === "business") {
        await tx.tenant.update({ where: { id: tenantId }, data: { name: c.name } });
      } else if (c.kind === "stock") {
        const tenant = await tx.tenant.findUniqueOrThrow({
          where: { id: tenantId },
          select: { businessType: true },
        });
        const wholesale = tenant.businessType === "WHOLESALE";
        const found = await tx.medicine.findMany({
          where: { barcode: { in: c.rows.map((r) => r.barcode) } },
          select: {
            id: true,
            barcode: true,
            unit: true,
            units: { select: { name: true, factor: true } },
          },
        });
        const medicines = new Map(found.map((m) => [m.barcode, m]));
        const existing = await tx.stockBatch.findMany({
          where: { branchId, medicineId: { in: found.map((m) => m.id) } },
          select: { batchNo: true, medicineId: true },
        });
        const keys = new Set(existing.map((b) => b.medicineId + ":" + b.batchNo.toLowerCase()));
        const batches = c.rows.map((r, i) => {
          const medicine = medicines.get(r.barcode);
          if (!medicine)
            throw new BadRequestException(
              "Row " + (i + 2) + ": add barcode " + r.barcode + " to Medicines first",
            );
          const medicineId = medicine.id;
          const boxFactor = wholesale ? wholesaleBoxFactor(medicine.unit, medicine.units) : 1;
          if (
            wholesale &&
            (!r.stockUnit || !boxFactor || !r.trade || (r.stockUnit === "Carton" && r.packSize < 2))
          )
            throw new BadRequestException(
              `Row ${i + 2}: provide a Box or Carton, its conversion and trade price`,
            );
          const packSize = wholesale
            ? (r.stockUnit === "Box" ? 1 : r.packSize) * (boxFactor ?? 1)
            : r.packSize;
          const quantity = wholesale ? r.units * packSize : r.units;
          if (quantity > 2147483647 || packSize > 2147483647)
            throw new BadRequestException(`Row ${i + 2}: stock quantity is too large`);
          const key = medicineId + ":" + r.batch.toLowerCase();
          if (keys.has(key)) throw new BadRequestException("Duplicate batch at row " + (i + 2));
          keys.add(key);
          total += BigInt(r.units);
          return {
            id: randomUUID(),
            tenantId,
            branchId,
            medicineId,
            batchNo: r.batch,
            expiry: new Date(r.expiry),
            quantity,
            packSize,
            packCostPaisa: r.cost,
            mrpPaisa: r.mrp,
            tpPaisa: r.trade ?? r.cost,
          };
        });
        await tx.stockBatch.createMany({ data: batches });
        await tx.stockMovement.createMany({
          data: batches.map((b) => ({
            tenantId,
            batchId: b.id,
            toBranchId: branchId,
            type: "OPENING",
            quantity: b.quantity,
            documentId: b.id,
          })),
        });
      } else if (c.kind !== "complete") {
        const supplier = c.kind === "suppliers";
        const partyType = supplier ? "SUPPLIER" : "CUSTOMER";
        const key = (name: string, phone: string) =>
          JSON.stringify([name.trim().toLowerCase(), phone.trim()]);
        const people = supplier
          ? (
              await tx.supplier.findMany({
                where: { archived: false },
                select: { name: true, contact: true, id: true },
              })
            ).map((s) => ({ ...s, phone: s.contact }))
          : await tx.customer.findMany({ select: { name: true, phone: true, id: true } });
        const existing = new Map(people.map((p) => [key(p.name, p.phone), p.id]));
        const seen = new Set<string>();
        const rows = c.rows.map((p, i) => {
          const k = key(p.name, p.phone);
          if (seen.has(k) || existing.has(k))
            throw new BadRequestException(
              "Duplicate " + partyType.toLowerCase() + " at row " + (i + 2),
            );
          seen.add(k);
          total += p.balance;
          return { ...p, id: randomUUID() };
        });
        if (supplier)
          await tx.supplier.createMany({
            data: rows.map((p) => ({
              tenantId,
              id: p.id,
              name: p.name,
              contact: p.phone,
              ntn: "",
              strn: "",
              termsDays: 0,
              archived: false,
            })),
          });
        else
          await tx.customer.createMany({
            data: rows.map((p) => ({
              tenantId,
              id: p.id,
              name: p.name,
              phone: p.phone,
              ntn: "",
              strn: "",
              filerStatus: "UNREGISTERED",
            })),
          });
        await tx.ledgerEntry.createMany({
          data: rows.map((p) => ({
            tenantId,
            branchId,
            partyType,
            partyId: p.id,
            documentId: randomUUID(),
            type: "OPENING",
            creditPaisa: supplier ? p.balance : 0n,
            debitPaisa: supplier ? 0n : p.balance,
          })),
        });
      }
      const after = "rows" in c ? { count: c.rows.length, total: total.toString() } : c;
      await tx.auditLog.create({
        data: { tenantId, actorUserId: userId, ...target, action: "setup." + c.kind, after },
      });
      return { ok: true };
    });
  }
}
@Module({ imports: [AuthModule], controllers: [Onboarding, Platform] })
export class OnboardingModule {}
