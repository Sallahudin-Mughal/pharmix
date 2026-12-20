import { randomUUID } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { toPaisa, fromPaisa, isWholesalePack, wholesalePackKind } from "@pharmix/shared";
import { z } from "zod";
import { PermissionsService } from "../../common/auth/permissions.service";
import { AuditService } from "../../common/audit/audit.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { medicine, issues, parse, search, rule, group, id } from "./schema";

type Tx = Prisma.TransactionClient;
function validateWholesalePacks(item: z.infer<typeof medicine>, previousUnit?: string) {
  if (previousUnit && item.unit !== previousUnit) {
    throw new BadRequestException(
      "Keep the recorded unit of this medicine. Configure its Box and Carton conversions instead.",
    );
  }
  if (!previousUnit && wholesalePackKind(item.unit) !== "Box") {
    throw new BadRequestException("The base unit for new wholesale medicines must be Box.");
  }
  if (item.units.some((pack) => !isWholesalePack(pack.name))) {
    throw new BadRequestException("Wholesale pack conversions support Box and Carton only.");
  }
  const kinds = [item.unit, ...item.units.map(({ name }) => name)]
    .map(wholesalePackKind)
    .filter(Boolean);
  if (new Set(kinds).size !== kinds.length)
    throw new BadRequestException("Use one conversion for Box and one for Carton.");
}
type Group = z.infer<typeof group>;
type Entry = z.infer<typeof medicine>;
const byName = { orderBy: { name: "asc" } } as const;
const DEFAULT_TAX_CATEGORY = "General";

async function lists(tx: Tx) {
  return {
    manufacturer: await tx.manufacturer.findMany(byName),
    category: await tx.category.findMany(byName),
    taxCategory: await tx.taxCategory.findMany(byName),
  };
}

async function ensureDefaultTaxCategory(
  tx: Tx,
  tenantId: string,
  references: Awaited<ReturnType<typeof lists>>,
) {
  const existing = references.taxCategory[0];
  if (existing) return existing.id;
  const created = await tx.taxCategory.create({
    data: { tenantId, name: DEFAULT_TAX_CATEGORY },
    select: { id: true, name: true },
  });
  references.taxCategory.push({ ...created, tenantId });
  return created.id;
}

async function prepare(
  tx: Tx,
  tenantId: string,
  item: Entry,
  references: Awaited<ReturnType<typeof lists>>,
) {
  const { manufacturer, category, taxCategory, price, buyingPrice, units, ...fields } = item;
  function lookup(key: "manufacturer" | "category", value: string) {
    const match = references[key].find((row) => row.name === value);
    if (!match) throw new BadRequestException("Unknown " + key + ": " + value);
    return match.id;
  }
  const taxCategoryId = taxCategory
    ? (() => {
        const match = references.taxCategory.find((row) => row.name === taxCategory);
        if (!match) throw new BadRequestException("Unknown taxCategory: " + taxCategory);
        return match.id;
      })()
    : await ensureDefaultTaxCategory(tx, tenantId, references);
  return {
    data: {
      ...fields,
      tenantId,
      formula: item.formula?.trim() || null,
      barcode: item.barcode ?? null,
      hsCode: item.hsCode ?? null,
      schedule: item.schedule ?? null,
      pricePaisa: toPaisa(price),
      ...(buyingPrice === undefined ? {} : { buyingPricePaisa: toPaisa(buyingPrice) }),
      manufacturerId: lookup("manufacturer", manufacturer),
      categoryId: lookup("category", category),
      taxCategoryId,
    },
    units: [{ name: item.unit, factor: 1 }, ...units],
  };
}

@Injectable()
export class CatalogService {
  constructor(
    private readonly permissions: PermissionsService,
    private readonly db: PrismaService,
    private readonly context: TenantContext,
    private readonly audit: AuditService,
  ) {}

  async find(query: unknown) {
    const { q, offset, scope, limit } = parse(search, query);
    const match = { contains: q.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
    const where = q
      ? { OR: [{ brand: match }, { generic: match }, { formula: match }, { barcode: match }] }
      : {};
    const globalWhere = q ? { OR: [{ brand: match }, { generic: match }, { barcode: match }] } : {};
    const options = {
      where,
      skip: offset,
      take: limit,
      orderBy: [{ brand: "asc" as const }, { id: "asc" as const }],
    };
    return this.db.withTenant(this.context.requireTenantId(), async (tx) => {
      if (scope === "global") {
        const available = { ...globalWhere, overrides: { none: {} } };
        const total = await tx.globalMedicine.count({ where: available });
        const items = await tx.globalMedicine.findMany({
          ...options,
          where: available,
        });
        return { items, total, more: offset + limit < total };
      }
      const total = await tx.medicine.count({ where });
      const canManage = this.permissions.has(this.context.require().role, "catalog.manage");
      const rows = await tx.medicine.findMany({
        ...options,
        include: {
          manufacturer: true,
          category: true,
          taxCategory: true,
          units: { orderBy: { factor: "asc" } },
        },
      });
      const batchRows = rows.length
        ? await tx.stockBatch.findMany({
            where: { medicineId: { in: rows.map((row) => row.id) } },
            orderBy: { createdAt: "desc" },
            distinct: ["medicineId"],
            select: { medicineId: true, batchNo: true },
          })
        : [];
      const batchByMedicine = new Map(batchRows.map((row) => [row.medicineId, row.batchNo]));
      const missingBuyingPrice = canManage
        ? rows.filter((row) => row.buyingPricePaisa == null).map((row) => row.id)
        : [];
      const receivedCosts = missingBuyingPrice.length
        ? await tx.stockBatch.findMany({
            where: {
              medicineId: { in: missingBuyingPrice },
              item: { packs: { gt: 0 }, grn: { status: { not: "VOID" } } },
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            distinct: ["medicineId"],
            select: { medicineId: true, packSize: true, packCostPaisa: true },
          })
        : [];
      const costByMedicine = new Map(
        receivedCosts.map((row) => [
          row.medicineId,
          {
            packSize: row.packSize,
            packCost: fromPaisa(row.packCostPaisa),
          },
        ]),
      );
      const items = rows.map((row) => ({
        id: row.id,
        globalId: row.globalId,
        brand: row.brand,
        generic: row.generic,
        formula: row.formula,
        form: row.form,
        strength: row.strength,
        manufacturer: row.manufacturer.name,
        category: row.category.name,
        taxCategory: row.taxCategory.name,
        price: fromPaisa(row.pricePaisa),
        ...(canManage && {
          buyingPrice: row.buyingPricePaisa == null ? null : fromPaisa(row.buyingPricePaisa),
          receivedCost: costByMedicine.get(row.id),
        }),
        unit: row.unit,
        barcode: row.barcode,
        batchNo: batchByMedicine.get(row.id) ?? null,
        schedule: row.schedule,
        hsCode: row.hsCode,
        controlled: row.controlled,
        prescriptionRequired: row.prescriptionRequired,
        isTaxInclusive: row.isTaxInclusive,
        units: row.units
          .filter((unit) => unit.name !== row.unit)
          .map(({ name, factor }) => ({ name, factor })),
      }));
      return { items, total, more: offset + limit < total };
    });
  }

  references() {
    return this.db.withTenant(this.context.requireTenantId(), async (tx) => ({
      ...(await lists(tx)),
      rules: await tx.taxRule.findMany({ orderBy: { validFrom: "desc" } }),
    }));
  }

  private async change<T>(
    action: string,
    work: (
      tx: Tx,
      tenantId: string,
    ) => Promise<{ result: T; entityId?: string; details: Prisma.InputJsonObject }>,
    referenceConflict = "Reference missing or still in use",
  ) {
    const { tenantId, userId } = this.context.require();
    try {
      return await this.db.withTenant(tenantId, async (tx) => {
        const { result, entityId, details } = await work(tx, tenantId);
        await this.audit.record(tx, {
          tenantId,
          actorUserId: userId,
          action,
          entityType: "catalog",
          entityId,
          after: details,
        });
        return result;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError) {
        if (error.code === "P2002" || error.meta?.code === "23505")
          throw new ConflictException("Duplicate name, medicine or barcode");
        if (error.code === "P2003" || error.meta?.code === "23503")
          throw new ConflictException(referenceConflict);
        if (error.code === "P2025") throw new NotFoundException("Catalog record not found");
      }
      throw error;
    }
  }

  reference(key: Group, value: string | null, recordId?: string) {
    if (key === "taxCategory" && !this.permissions.has(this.context.require().role, "tax.manage"))
      throw new ForbiddenException("Tax permission required");
    const record = recordId ? parse(id, recordId) : undefined;
    return this.change("CATALOG_REFERENCE_CHANGED", async (tx, tenantId) => {
      const table = {
        manufacturer: Prisma.sql`manufacturers`,
        category: Prisma.sql`categories`,
        taxCategory: Prisma.sql`tax_categories`,
      }[key];
      const target = record ?? randomUUID();
      let count: number;
      if (value === null) {
        if (key === "taxCategory")
          await tx.$queryRaw`SELECT id FROM tax_categories WHERE id=${target}::uuid FOR UPDATE`;
        if (key === "taxCategory" && (await tx.taxRule.count({ where: { taxCategoryId: target } })))
          throw new ConflictException("Remove linked rules first");
        count = await tx.$executeRaw`DELETE FROM ${table} WHERE id=${target}::uuid`;
      } else if (record) {
        count = await tx.$executeRaw`UPDATE ${table} SET name=${value} WHERE id=${target}::uuid`;
      } else {
        count =
          await tx.$executeRaw`INSERT INTO ${table} (id,tenant_id,name) VALUES (${target}::uuid,${tenantId}::uuid,${value})`;
      }
      if (!count) throw new NotFoundException("Reference not found");
      return { entityId: target, result: { id: target }, details: { key, name: value } };
    });
  }

  saveRule(body: unknown, recordId?: string) {
    const data = parse(rule, body);
    const record = recordId ? parse(id, recordId) : undefined;
    return this.change("TAX_RULE_SAVED", async (tx, tenantId) => {
      const locked = await tx.$queryRaw<
        unknown[]
      >`SELECT id FROM tax_categories WHERE id=${data.taxCategoryId}::uuid FOR UPDATE`;
      if (!locked.length) throw new BadRequestException("Unknown tax category");
      const overlap = await tx.taxRule.findFirst({
        where: {
          taxCategoryId: data.taxCategoryId,
          code: data.code,
          buyerType: data.buyerType,
          ...(record ? { id: { not: record } } : {}),
          ...(data.validTo ? { validFrom: { lte: data.validTo } } : {}),
          OR: [{ validTo: null }, { validTo: { gte: data.validFrom } }],
        },
      });
      if (overlap) throw new ConflictException("Overlapping dates for this tax rule");
      const fields = { ...data, validTo: data.validTo ?? null };
      const result = record
        ? await tx.taxRule.update({ where: { id: record }, data: fields })
        : await tx.taxRule.create({ data: { tenantId, ...fields } });
      return {
        result,
        entityId: result.id,
        details: {
          ...fields,
          validFrom: fields.validFrom.toISOString(),
          validTo: fields.validTo?.toISOString() ?? null,
        },
      };
    });
  }

  removeRule(recordId: string) {
    const target = parse(id, recordId);
    return this.change("TAX_RULE_DELETED", async (tx) => {
      const result = await tx.taxRule.delete({ where: { id: target } });
      return {
        result: { id: target },
        entityId: target,
        details: { code: result.code, rateBps: result.rateBps },
      };
    });
  }

  save(body: unknown, recordId?: string) {
    const item = parse(medicine, body);
    const target = recordId ? parse(id, recordId) : randomUUID();
    return this.change(recordId ? "MEDICINE_UPDATED" : "MEDICINE_CREATED", async (tx, tenantId) => {
      const refs = await lists(tx);
      const { data, units } = await prepare(tx, tenantId, item, refs);
      const previous = recordId
        ? await tx.medicine.findUniqueOrThrow({ where: { id: target } })
        : null;
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { businessType: true },
      });
      if (tenant.businessType === "WHOLESALE") validateWholesalePacks(item, previous?.unit);
      if (previous) {
        if (previous.globalId !== (item.globalId ?? null))
          throw new BadRequestException("Cannot change shared origin");
        await tx.medicine.update({ where: { id: target }, data });
        await tx.medicineUnit.deleteMany({ where: { medicineId: target } });
      } else await tx.medicine.create({ data: { id: target, ...data } });
      await tx.medicineUnit.createMany({
        data: units.map((unit) => ({ ...unit, tenantId, medicineId: target })),
      });
      return {
        result: { id: target },
        entityId: target,
        details: {
          brand: item.brand,
          price: item.price,
          previousPrice: previous ? fromPaisa(previous.pricePaisa) : null,
          ...(item.buyingPrice === undefined
            ? {}
            : {
                buyingPrice: item.buyingPrice,
                previousBuyingPrice:
                  previous?.buyingPricePaisa == null ? null : fromPaisa(previous.buyingPricePaisa),
              }),
        },
      };
    });
  }

  removeMedicine(recordId: string) {
    const target = parse(id, recordId);
    return this.change(
      "MEDICINE_DELETED",
      async (tx, tenantId) => {
        const { brand, strength } = await tx.medicine.delete({
          where: { tenantId, id: target },
          select: { brand: true, strength: true },
        });
        return { result: { id: target }, entityId: target, details: { brand, strength } };
      },
      "This medicine is linked to stock, transactions, or pricing records and cannot be deleted.",
    );
  }

  importRows(body: unknown) {
    const rows = parse(z.array(z.unknown()).min(1).max(100), body);
    return this.change("MEDICINES_IMPORTED", async (tx, tenantId) => {
      const refs = await lists(tx);
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { businessType: true },
      });
      const errors: { index: number; message: string }[] = [];
      const pending = [];
      for (const [index, row] of rows.entries()) {
        const result = medicine.safeParse(row);
        if (!result.success) {
          errors.push({ index, message: issues(result.error) });
          continue;
        }
        if (result.data.globalId) {
          errors.push({ index, message: "Use the shared catalog to add global items" });
          continue;
        }
        try {
          if (tenant.businessType === "WHOLESALE") validateWholesalePacks(result.data);
          pending.push({
            index,
            id: randomUUID(),
            ...(await prepare(tx, tenantId, result.data, refs)),
          });
        } catch (error) {
          if (!(error instanceof BadRequestException)) throw error;
          errors.push({ index, message: error.message });
        }
      }
      const inserted = await tx.medicine.createManyAndReturn({
        data: pending.map(({ id, data }) => ({ id, ...data })),
        skipDuplicates: true,
        select: { id: true },
      });
      const ids = new Set(inserted.map((row) => row.id));
      const units = [];
      for (const row of pending) {
        if (!ids.has(row.id)) {
          errors.push({ index: row.index, message: "Duplicate medicine or barcode" });
          continue;
        }
        for (const unit of row.units) units.push({ ...unit, tenantId, medicineId: row.id });
      }
      if (units.length) await tx.medicineUnit.createMany({ data: units });
      return {
        result: { created: ids.size, errors },
        details: { created: ids.size, rejected: errors.length },
      };
    });
  }
}
