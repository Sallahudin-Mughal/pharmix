import type { NextRequest } from "next/server";
import { handle } from "../../../../../../api/next/handler";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const preferredRegion = "sin1";

async function api(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const cookies = Object.fromEntries(
    request.cookies.getAll().map(({ name, value }) => [name, value]),
  );
  const ip =
    request.headers.get("x-real-ip") ??
    request.headers.get("x-forwarded-for")?.split(",")[0].trim() ??
    "127.0.0.1";
  return handle(request, path, cookies, ip);
}
export {
  api as GET,
  api as HEAD,
  api as POST,
  api as PUT,
  api as PATCH,
  api as DELETE,
  api as OPTIONS,
};
