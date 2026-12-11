import { Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PrismaClient } from "@prisma/client";

/**
 * Phase 1: plain Prisma client.
 *
 * Phase 2 wraps every query in a transaction that first runs
 *   SELECT set_config('app.tenant_id', $1, true)
 * so RLS policies can see the tenant (D10). Keeping that logic in one service
 * is why nothing else in the API touches PrismaClient directly.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor(config: ConfigService) {
    super({
      datasources: { db: { url: config.getOrThrow<string>("DATABASE_URL") } },
      log:
        config.get<string>("NODE_ENV") === "development"
          ? [
              { emit: "event", level: "warn" },
              { emit: "event", level: "error" },
            ]
          : [{ emit: "event", level: "error" }],
    });
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.$connect();
      this.logger.log("Database connected");
    } catch (error) {
      // Phase 1 runs the design system before Postgres exists on every machine.
      // Production must never boot half-alive, though.
      if (process.env.NODE_ENV === "production") {
        throw error;
      }
      this.logger.warn(
        `Database unreachable — API started without DB. Health will report "down". (${(error as Error).message})`,
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Cheap liveness probe used by /health. Never throws. */
  async ping(): Promise<{ ok: boolean; latencyMs: number }> {
    const startedAt = process.hrtime.bigint();
    try {
      await this.$queryRaw`SELECT 1`;
      return {
        ok: true,
        latencyMs: Math.round(Number(process.hrtime.bigint() - startedAt) / 1_000_000),
      };
    } catch {
      return { ok: false, latencyMs: -1 };
    }
  }
}
