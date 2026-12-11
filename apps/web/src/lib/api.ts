const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000/api/v1";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

const DEFAULT_TIMEOUT_MS = 8_000;

/**
 * Single place the browser talks to the API. `credentials: include` matters
 * once Phase 2 adds refresh cookies.
 */
export async function apiGet<T>(
  path: string,
  init?: RequestInit & { timeoutMs?: number },
): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...rest } = init ?? {};
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      method: "GET",
      credentials: "include",
      headers: { accept: "application/json", ...(rest.headers ?? {}) },
      signal: controller.signal,
      cache: "no-store",
    });

    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as {
        message?: string;
        code?: string;
      } | null;
      throw new ApiError(
        body?.message ?? `Request failed (${response.status})`,
        response.status,
        body?.code,
      );
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  uptimeSeconds: number;
  time: string;
  database: { ok: boolean; latencyMs: number };
}

export function getHealth(): Promise<HealthResponse> {
  return apiGet<HealthResponse>("/health");
}
