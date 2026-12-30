import { randomUUID } from "node:crypto";
import { toJsonSafe } from "@pharmix/shared";
import { createServices, type Services } from "./routes";
import { ACCESS_COOKIE } from "./common/auth/auth.types";
import { assertActive } from "./common/auth/suspension";
import { JsonLogger } from "./common/logger/json.logger";
import {
  BadRequestException,
  ForbiddenException,
  HttpException,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
  Response as Cookies,
  type Request as Client,
} from "./common/runtime";
import type { Query, Route } from "./http";
import { maxBytes } from "./modules/pos/prescriptions";

const logger = new JsonLogger("http");
let startup: Promise<Services> | undefined;
export async function initialize(s = createServices()) {
  await s.prismaService.onModuleInit();
  await s.permissionsService.onModuleInit();
  s.simpleJobService.onModuleInit();
  s.prescriptionFiles.onModuleInit();
  return s;
}
// Only fixed categories may leave the server. Driver messages can contain credentials.
export function startupCode(error: unknown) {
  if (!(error instanceof Error)) return "API_STARTUP_FAILED";
  if (error.message.startsWith("Invalid environment configuration:")) {
    if (error.message.includes(" - JWT_SECRET:")) return "CONFIG_JWT_INVALID";
    if (error.message.includes(" - DATABASE_URL:")) return "CONFIG_DATABASE_INVALID";
    return "CONFIG_INVALID";
  }
  if (error.message.startsWith("DATABASE_URL and MIGRATION_DATABASE_URL must differ"))
    return "CONFIG_DATABASE_ROLE_CONFLICT";
  const driver = error as Error & { errorCode?: string; code?: string };
  switch (driver.errorCode ?? driver.code) {
    case "P1000":
      return "DB_AUTH_FAILED";
    case "P1001":
    case "P1002":
    case "P1017":
      return "DB_UNAVAILABLE";
    case "P1010":
      return "DB_ACCESS_DENIED";
    case "P1011":
      return "DB_TLS_FAILED";
    case "P1013":
      return "CONFIG_DATABASE_INVALID";
    case "P2024":
    case "P2037":
      return "DB_CONNECTION_LIMIT";
  }
  if (/query engine|libquery_engine|prisma client did not initialize/i.test(error.message))
    return "DB_ENGINE_UNAVAILABLE";
  return "API_STARTUP_FAILED";
}

function services() {
  return (startup ??= initialize().catch((error) => {
    startup = undefined;
    throw error;
  }));
}

function resolve(routes: Route[], method: string, segments: string[]) {
  for (const route of routes) {
    if (route.method !== method) continue;
    const parts = route.path.split("/");
    if (parts.length !== segments.length) continue;
    const params: Record<string, string> = {};
    if (
      parts.every((part, i) => {
        if (!part.startsWith(":")) return part === segments[i];
        params[part.slice(1)] = segments[i];
        return true;
      })
    )
      return { route, params };
  }
  throw new NotFoundException("Cannot " + method + " /api/v1/" + segments.join("/"));
}

async function readBytes(req: Request, limit: number) {
  if (Number(req.headers.get("content-length")) > limit)
    throw new PayloadTooLargeException("request entity too large");
  const reader = req.body?.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (reader)
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel();
        throw new PayloadTooLargeException("request entity too large");
      }
      chunks.push(value);
    }
  return Buffer.concat(chunks);
}
async function readBody(req: Request) {
  const type = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (!req.body || !["application/json", "application/x-www-form-urlencoded"].includes(type ?? ""))
    return undefined;
  const raw = (await readBytes(req, 102400)).toString("utf8");
  if (type === "application/x-www-form-urlencoded") return queryObject(new URLSearchParams(raw));
  if (!raw) return {};
  try {
    if (!/^\s*[{[]/.test(raw)) throw Error();
    return JSON.parse(raw);
  } catch {
    throw new BadRequestException("Invalid JSON body");
  }
}
async function readImage(req: Request) {
  const bytes = await readBytes(req, maxBytes + 65536);
  const form = await new Response(new Uint8Array(bytes), { headers: req.headers })
    .formData()
    .catch(() => {
      throw new BadRequestException("Invalid multipart form");
    });
  const file = form.get("image");
  if (!file || typeof file === "string" || [...form.keys()].length !== 1)
    throw new BadRequestException("Choose an image up to 5 MB");
  if (file.size > maxBytes) throw new PayloadTooLargeException("File too large");
  return { buffer: Buffer.from(await file.arrayBuffer()), mimetype: file.type };
}
function queryObject(search: URLSearchParams) {
  const result: Query = Object.create(null);
  for (const [key, value] of search) {
    const old = result[key];
    result[key] = old === undefined ? value : [old].flat().concat(value);
  }
  return result;
}
async function dispatch(
  s: Services,
  req: Request,
  segments: string[],
  request: Client,
  headers: Headers,
) {
  const { route, params } = resolve(s.routes, req.method === "HEAD" ? "GET" : req.method, segments);
  const token =
    (request.headers.authorization?.startsWith("Bearer ")
      ? request.headers.authorization.slice(7).trim()
      : "") || request.cookies[ACCESS_COOKIE];
  const payload = token
    ? await s.tokenService.verifyAccess(token).catch(() => undefined)
    : undefined;
  const auth = payload
    ? { tenantId: payload.tid, userId: payload.sub, role: payload.role }
    : undefined;
  const run = async () => {
    if (!route.public) {
      if (!auth) throw new UnauthorizedException("Authentication required");
      const { tenantId, userId, role } = auth;
      await s.prismaService.withTenant(tenantId, async (tx) => {
        await assertActive(tx, tenantId);
        const user = await tx.user.findUnique({
          where: { id: userId, tenantId },
          select: { status: true, role: true },
        });
        if (user?.status !== "ACTIVE" || user.role !== role)
          throw new UnauthorizedException("Session is no longer valid");
      });
    }
    if (route.permissions) {
      if (!auth) throw new UnauthorizedException("Authentication required");
      if (!s.permissionsService.hasAll(auth.role, route.permissions))
        throw new ForbiddenException("Your role does not allow this action");
    }
    const result = await route.run({
      request,
      response: new Cookies(headers),
      params,
      query: queryObject(new URL(req.url).searchParams),
      body: route.upload ? undefined : await readBody(req),
      file: route.upload ? await readImage(req) : undefined,
    });
    const status = route.status ?? (req.method === "POST" ? 201 : 200);
    return status === 204 || result === undefined
      ? new Response(null, { status, headers })
      : Response.json(toJsonSafe(result), { status, headers });
  };
  return auth ? s.tenantContext.run(auth, run) : run();
}

export async function handle(
  req: Request,
  segments: string[],
  cookies: Record<string, string>,
  ip: string,
  provided?: Services,
) {
  const start = performance.now();
  const path = new URL(req.url).pathname;
  const requestId = req.headers.get("x-request-id") ?? randomUUID();
  const headers = new Headers({ "cache-control": "private, no-store", "x-request-id": requestId });
  const origin = req.headers.get("origin");
  const allowed = (process.env.WEB_ORIGIN ?? "http://localhost:3000")
    .split(",")
    .map((x) => x.trim());
  if (process.env.NODE_ENV === "development" && allowed.includes("http://localhost:3000"))
    allowed.push("http://localhost:3001");
  if (origin && allowed.includes(origin)) {
    headers.set("access-control-allow-origin", origin);
    headers.set("access-control-allow-credentials", "true");
    headers.set("vary", "Origin");
  }
  if (req.method === "OPTIONS") {
    headers.set("access-control-allow-methods", "GET,HEAD,PUT,PATCH,POST,DELETE");
    headers.set(
      "access-control-allow-headers",
      req.headers.get("access-control-request-headers") ?? "content-type,authorization",
    );
    return new Response(null, { status: 204, headers });
  }
  let result: Response;
  let active = provided;
  try {
    active ??= await services();
    result = await dispatch(
      active,
      req,
      segments,
      { cookies, ip, headers: Object.fromEntries(req.headers) },
      headers,
    );
  } catch (error) {
    const known = error instanceof HttpException;
    const status = known ? error.status : 500;
    const startup = active ? undefined : startupCode(error);
    if (status >= 500) logger.error("request failed", { requestId, path, startup }, error);
    result = Response.json(
      {
        statusCode: status,
        ...(startup && path === "/api/v1/health" ? { diagnostic: startup } : {}),
        code: known ? error.name : "INTERNAL_ERROR",
        message: known ? error.detail : "Internal server error",
        requestId,
        timestamp: new Date().toISOString(),
        path,
      },
      { status, headers },
    );
  }
  logger.log("request", {
    requestId,
    path,
    method: req.method,
    status: result.status,
    durationMs: Math.round(performance.now() - start),
  });
  return req.method === "HEAD"
    ? new Response(null, { status: result.status, headers: result.headers })
    : result;
}
