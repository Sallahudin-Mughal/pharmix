import type { NextRequest } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const preferredRegion = "sin1";

const requestHeaders = [
  "accept",
  "authorization",
  "content-type",
  "cookie",
  "origin",
  "user-agent",
  "x-request-id",
];
const responseHeaders = [
  "content-type",
  "content-disposition",
  "content-range",
  "accept-ranges",
  "x-request-id",
];

function getApiOrigin() {
  const value = process.env.API_PROXY_ORIGIN?.trim();
  if (!value) return null;

  try {
    const url = new URL(value);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    ) {
      return null;
    }
    return url;
  } catch {
    return null;
  }
}

function copyHeaders(source: Headers, names: string[]) {
  const headers = new Headers();
  for (const name of names) {
    const value = source.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}

async function proxy(request: NextRequest) {
  const target = getApiOrigin();
  if (!target) {
    return Response.json({ message: "Pharmix API proxy is not configured." }, { status: 503 });
  }
  target.pathname = request.nextUrl.pathname;
  target.search = request.nextUrl.search;

  // Use the upstream hostname so Railway can route the request.
  const options: RequestInit & { duplex?: "half" } = {
    method: request.method,
    headers: copyHeaders(request.headers, requestHeaders),
    cache: "no-store",
    redirect: "manual",
    signal: request.signal,
  };
  if (request.body && request.method !== "GET" && request.method !== "HEAD") {
    options.body = request.body;
    options.duplex = "half";
  }

  let upstream: Response;
  try {
    upstream = await fetch(target, options);
  } catch {
    return Response.json({ message: "Pharmix API is unreachable." }, { status: 502 });
  }

  if (upstream.status === 404 && upstream.headers.get("x-railway-fallback") === "true") {
    console.error("Railway could not route the Pharmix API request", {
      host: target.hostname,
      edge: upstream.headers.get("x-railway-edge"),
      requestId: upstream.headers.get("x-railway-request-id"),
    });
    await upstream.body?.cancel();
    return Response.json(
      { message: "Railway could not route the Pharmix API request. Check API_PROXY_ORIGIN." },
      { status: 502, headers: { "Cache-Control": "private, no-store" } },
    );
  }

  const headers = copyHeaders(upstream.headers, responseHeaders);
  // Login and logout send separate access and refresh cookies.
  for (const cookie of upstream.headers.getSetCookie()) {
    headers.append("Set-Cookie", cookie);
  }
  headers.set("Cache-Control", "private, no-store");

  return new Response(upstream.body, { status: upstream.status, headers });
}

export {
  proxy as GET,
  proxy as HEAD,
  proxy as POST,
  proxy as PUT,
  proxy as PATCH,
  proxy as DELETE,
  proxy as OPTIONS,
};
