import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient, type Prisma } from "@prisma/client";

import { TenantContext } from "../common/tenant/tenant-context";

/** The Prisma client without the escape hatches (composition, not inheritance). */
export type TenantDb = Omit<
  PrismaClient,
  "$transaction" | "$connect" | "$disconnect" | "$extends" | "$on" | "$use" | "$metrics"
>;

/**
 * Single owner of the database connection.
 *
 * D10 in one sentence: every tenant query runs inside a transaction whose first
 * statement is `SELECT set_config('app.tenant_id', <tenant>, true)`, so the RLS
 * policies in `prisma/rls/` can see the tenant.
 *
 * - `db` is the magic client for ordinary reads/writes. It reads the tenant from
 *   TenantContext and wraps the query automatically. Using it without a context
 *   throws instead of silently returning zero rows.
 * - `withTenant()` is used by auth flows, where the tenant is known before the
 *   request has an identity (login, refresh, reset) or when several statements
 *   must share one transaction (signup, token rotation).
 * - `transaction()` is for signup, where the new tenant does not exist yet.
 */
@Injectable()
export class PrismaService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);
  private readonly client: PrismaClient;

  /** Tenant-scoped client. Use this for all ordinary application queries. */
  readonly db: TenantDb;

  constructor(
    config: ConfigService,
    private readonly context: TenantContext,
  ) {
    this.client = new PrismaClient({
      datasources: { db: { url: config.getOrThrow<string>("DATABASE_URL") } },
      log:
        config.get<string>("NODE_ENV") === "development"
          ? [
              { emit: "event", level: "warn" },
              { emit: "event", level: "error" },
            ]
          : [{ emit: "event", level: "error" }],
    });

    const base = this.client;
    const tenantContext = this.context;

    this.db = base.$extends({
      query: {
        $allModels: {
          async $allOperations({ args, query }) {
            const tenantId = tenantContext.requireTenantId();
            // `set_config(..., true)` is transaction-local, so it cannot leak
            // into the next request that reuses this pooled connection.
            const [, result] = await base.$transaction([
              base.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`,
              query(args),
            ]);
            return result;
          },
        },
      },
    }) as unknown as TenantDb;
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.client.$connect();
      this.logger.log("Database connected");
    } catch (error) {
      // Local development can run the design surface before Postgres exists.
      // Production must never boot half-alive.
      if (process.env.NODE_ENV === "production") {
        throw error;
      }
      this.logger.warn(
        `Database unreachable — API started without DB. Health will report "down". (${(error as Error).message})`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.$disconnect();
  }

  /** Cheap liveness probe used by /health. Never throws. */
  async ping(): Promise<{ ok: boolean; latencyMs: number }> {
    const startedAt = process.hrtime.bigint();
    try {
      await this.client.$queryRaw`SELECT 1`;
      return {
        ok: true,
        latencyMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1_000_000),
      };
    } catch {
      return { ok: false, latencyMs: -1 };
    }
  }

  /** Binds `app.tenant_id` for the rest of the transaction. */
  async setTenant(tx: Prisma.TransactionClient, tenantId: string): Promise<void> {
    await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
  }

  /** Interactive transaction with no tenant context yet (used by signup). */
  async transaction<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.client.$transaction(fn);
  }

  /** Interactive transaction that starts with the tenant context (D10). */
  async withTenant<T>(
    tenantId: string,
    fn: (tx: Prisma.TransactionClient) => Promise<T>,
    options?: { timeout: number },
  ): Promise<T> {
    return this.client.$transaction(async (tx) => {
      await this.setTenant(tx, tenantId);
      return fn(tx);
    }, options);
  }

  /** Escape hatch for scripts/tests only. Never expose to controllers. */
  get raw(): PrismaClient {
    return this.client;
  }
}
