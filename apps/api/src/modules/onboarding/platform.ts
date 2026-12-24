import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  Ip,
  OnModuleDestroy,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { PrismaClient, type BusinessType } from "@prisma/client";
import { z } from "zod";
import { Public } from "../../common/auth/decorators";
import { verifyPassword } from "../../common/crypto/password";
import { id, parse } from "../catalog/schema";
import { AuthService } from "../auth/auth.service";
import { normalizeSlug, SLUG_PATTERN } from "../auth/slug";

const pharmacyInput = z
  .object({
    businessName: z.string().trim().min(2).max(160),
    slug: z
      .string()
      .transform(normalizeSlug)
      .pipe(
        z.string().regex(SLUG_PATTERN, "Pharmacy code must have 3–32 letters, numbers or hyphens"),
      ),
    businessType: z.enum(["RETAIL", "WHOLESALE", "BOTH"]),
    fullName: z.string().trim().min(2).max(160),
    email: z.string().trim().email().max(254),
    password: z.string().min(8).max(128),
  })
  .strict();

const action = z.discriminatedUnion("action", [
  z.object({ action: z.literal("logout") }),
  z.object({
    action: z.literal("list"),
    search: z.string().trim().max(64),
    page: z.number().int().min(0).max(100000),
  }),
  z.object({
    action: z.enum(["suspend", "activate", "support"]),
    tenantId: id,
    reason: z.string().trim().min(5).max(200),
  }),
  z.object({
    action: z.literal("business_type"),
    tenantId: id,
    businessType: z.enum(["RETAIL", "WHOLESALE", "BOTH"]),
    reason: z.string().trim().min(5).max(200),
  }),
]);

@Public()
@Controller("platform")
export class Platform implements OnModuleDestroy {
  constructor(private readonly auth: AuthService) {}
  private sessions = new Map<string, number>();
  private failures = new Map<string, number[]>();
  private client?: PrismaClient;
  async onModuleDestroy() {
    await this.client?.$disconnect();
  }
  @Post("login")
  async login(@Body() body: unknown, @Ip() ip: string) {
    const { email, password } = parse(
      z.object({ email: z.string().email(), password: z.string().min(1).max(256) }),
      body,
    );
    const url = process.env.PLATFORM_DATABASE_URL;
    const hash = process.env.PLATFORM_PASSWORD_HASH;
    if (!url || !hash || !process.env.PLATFORM_EMAIL)
      throw new ServiceUnavailableException("Platform access has not been provisioned");
    const now = Date.now();
    for (const [key, at] of this.sessions) if (at <= now) this.sessions.delete(key);
    for (const [key, times] of this.failures)
      if (times.every((t) => t < now - 600000)) this.failures.delete(key);
    const attempts = (this.failures.get(ip) ?? []).filter((t) => t > now - 600000);
    if (attempts.length >= 5) throw new UnauthorizedException("Try again in 10 minutes");
    if (!verifyPassword(password, hash) || email !== process.env.PLATFORM_EMAIL) {
      this.failures.set(ip, [...attempts, now]);
      throw new UnauthorizedException("Invalid platform credentials");
    }
    this.failures.delete(ip);
    this.client ??= new PrismaClient({ datasourceUrl: url });
    const [role] = await this.client.$queryRaw<
      { name: string }[]
    >`SELECT current_user::text AS name`;
    if (role.name !== "pharmix_platform")
      throw new ServiceUnavailableException("Separate platform database role required");
    const token = randomBytes(32).toString("hex");
    this.sessions.set(token, now + 900000);
    return { token };
  }
  private requireSession(authorization: string | undefined) {
    const token = authorization?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
    const db = this.client;
    if (!db || !token || (this.sessions.get(token) ?? 0) <= Date.now())
      throw new UnauthorizedException("Sign in to the platform again");
    return { db, token };
  }

  @Post("pharmacies")
  createPharmacy(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
    @Ip() ip: string,
  ) {
    this.requireSession(authorization);
    return this.auth.provisionPharmacy(
      parse(pharmacyInput, body),
      { ip },
      process.env.PLATFORM_EMAIL!,
    );
  }

  @Post()
  async run(
    @Headers("authorization") authorization: string | undefined,
    @Body() body: unknown,
    @Ip() ip: string,
  ) {
    const { db, token } = this.requireSession(authorization);
    const c = parse(action, body);
    if (c.action === "logout") {
      this.sessions.delete(token);
      return { ok: true };
    }
    return db.$transaction(async (tx) => {
      const log = (tenantId: string) => ({
        tenantId,
        action: "platform." + c.action,
        entityType: "Platform",
        entityId: tenantId,
        ip,
        after: {
          operator: process.env.PLATFORM_EMAIL!,
          reason: "reason" in c ? c.reason : "Directory and usage overview",
        },
      });
      if (c.action === "list") {
        const where = {
          OR: [
            { name: { contains: c.search, mode: "insensitive" as const } },
            { slug: { contains: c.search, mode: "insensitive" as const } },
          ],
        };
        const total = await tx.tenant.count({ where });
        const rows = await tx.tenant.findMany({
          where,
          skip: c.page * 20,
          take: 20,
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          select: {
            id: true,
            name: true,
            slug: true,
            createdAt: true,
            businessType: true,
            _count: { select: { branches: true, users: true, saleRows: true } },
          },
        });
        if (!rows.length) return { rows: [], total };
        await tx.auditLog.createMany({ data: rows.map((r) => log(r.id)) });
        const suspended = await tx.$queryRaw<
          { tenant_id: string }[]
        >`SELECT tenant_id FROM platform_suspensions WHERE tenant_id=ANY(${rows.map((r) => r.id)}::uuid[])`;
        return {
          total,
          rows: rows.map((r) => ({ ...r, suspended: suspended.some((s) => s.tenant_id === r.id) })),
        };
      }
      const tenantId = c.tenantId;
      if (c.action === "business_type") {
        const [previous] = await tx.$queryRaw<{ businessType: BusinessType }[]>`
          SELECT business_type AS "businessType" FROM tenants WHERE id = ${tenantId}::uuid FOR UPDATE`;
        if (!previous) throw new BadRequestException("Pharmacy unavailable");
        if (previous.businessType === c.businessType) return { businessType: c.businessType };
        await tx.$executeRaw`
          UPDATE tenants SET business_type = ${c.businessType}::"BusinessType", updated_at = now()
          WHERE id = ${tenantId}::uuid`;
        const event = log(tenantId);
        await tx.auditLog.createMany({
          data: [
            {
              ...event,
              before: previous,
              after: { ...event.after, businessType: c.businessType },
            },
          ],
        });
        return { businessType: c.businessType };
      }
      const tenant = await tx.tenant.findUnique({
        where: { id: tenantId },
        select: { name: true },
      });
      if (!tenant) throw new BadRequestException("Pharmacy unavailable");
      await tx.auditLog.createMany({ data: [log(tenantId)] });
      if (c.action === "support") {
        const branches = await tx.branch.findMany({
          where: { tenantId },
          select: {
            code: true,
            name: true,
            isActive: true,
            _count: { select: { saleRows: true, stockBatchRows: true } },
          },
        });
        const audit = await tx.auditLog.findMany({
          where: { tenantId, entityType: "Platform" },
          orderBy: { createdAt: "desc" },
          take: 20,
          select: { action: true, createdAt: true, after: true },
        });
        return { name: tenant.name, branches, audit };
      }
      if (c.action === "suspend")
        await tx.$executeRaw`INSERT INTO platform_suspensions(tenant_id) VALUES (${tenantId}::uuid) ON CONFLICT DO NOTHING`;
      else await tx.$executeRaw`DELETE FROM platform_suspensions WHERE tenant_id=${tenantId}::uuid`;
      return { ok: true };
    });
  }
}
