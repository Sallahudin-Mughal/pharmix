import { Controller, Get } from "@nestjs/common";

import { PrismaService } from "../../prisma/prisma.service";

@Controller("health")
export class HealthController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Liveness + readiness in one cheap call.
   * `degraded` still returns 200: the process is alive, the DB is not.
   */
  @Get()
  async check() {
    const database = await this.prisma.ping();

    return {
      status: database.ok ? "ok" : "degraded",
      service: "pharmix-api",
      version: process.env.npm_package_version ?? "0.1.0",
      uptimeSeconds: Math.round(process.uptime()),
      time: new Date().toISOString(),
      database: {
        ok: database.ok,
        latencyMs: database.latencyMs,
      },
    };
  }
}
