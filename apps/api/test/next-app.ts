import { createServer } from "node:http";
import { createServices } from "../next/routes";
import { initialize, handle } from "../next/handler";
import { ConfigService } from "../next/common/runtime";
import { PrismaService } from "../next/prisma/prisma.service";
import { PrescriptionFiles } from "../next/modules/pos/prescriptions";

/** Run the Next API dispatch path over loopback for the existing Supertest suites. */
export class TestApp {
  private readonly services = createServices();
  private readonly server = createServer(async (incoming, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of incoming) chunks.push(chunk);
    const url = new URL(incoming.url!, "http://localhost");
    const req = new Request(url, {
      method: incoming.method,
      headers: incoming.headers as HeadersInit,
      body: chunks.length ? new Uint8Array(Buffer.concat(chunks)) : undefined,
    });
    const parts = url.pathname
      .replace(/^\/api\/v1\//, "/")
      .slice(1)
      .split("/")
      .map(decodeURIComponent);
    const cookies = Object.fromEntries(
      (incoming.headers.cookie ?? "")
        .split(";")
        .map((pair) => pair.trim().split("=").map(decodeURIComponent)),
    );
    const response = await handle(req, parts, cookies, "127.0.0.1", this.services);
    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      if (key !== "set-cookie") res.setHeader(key, value);
    });
    res.setHeader("set-cookie", response.headers.getSetCookie());
    res.end(Buffer.from(await response.arrayBuffer()));
  });
  getHttpServer() {
    return this.server;
  }
  get(key: typeof ConfigService): ConfigService;
  get(key: typeof PrismaService): PrismaService;
  get(key: typeof PrescriptionFiles): PrescriptionFiles;
  get(key: unknown) {
    if (key === ConfigService) return this.services.configService;
    if (key === PrismaService) return this.services.prismaService;
    if (key === PrescriptionFiles) return this.services.prescriptionFiles;
    throw Error("Unknown service");
  }
  async init() {
    for (const key of ["DATABASE_URL", "MIGRATION_DATABASE_URL"]) {
      const url = process.env[key];
      if (url && !["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname))
        throw Error("Local test database required");
    }
    await initialize(this.services);
  }
  async close() {
    this.services.prescriptionFiles.onModuleDestroy();
    this.services.simpleJobService.onModuleDestroy();
    await this.services.platform.onModuleDestroy();
    await this.services.prismaService.onModuleDestroy();
    this.server.close();
  }
}
