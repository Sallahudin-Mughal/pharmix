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

const DEFAULT_TIMEOUT_MS = 10_000;

interface RequestOptions extends Omit<RequestInit, "body"> {
  /** Plain object, serialised as JSON. */
  body?: unknown;
  timeoutMs?: number;
  /** Access-token expiry is normal; retry once after a silent refresh. */
  retryOn401?: boolean;
}

let refreshInFlight: Promise<boolean> | null = null;

/** Deduplicated silent refresh: many 401s at once produce one refresh call. */
function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    refreshInFlight = (async () => {
      try {
        const response = await fetch(`${API_BASE}/auth/refresh`, {
          method: "POST",
          credentials: "include",
          headers: { accept: "application/json", "content-type": "application/json" },
          body: "{}",
          cache: "no-store",
        });
        return response.ok;
      } catch {
        return false;
      } finally {
        refreshInFlight = null;
      }
    })();
  }

  return refreshInFlight;
}

/**
 * Single place the browser talks to the API.
 *
 * Auth lives in httpOnly cookies (`pharmix_access`, `pharmix_refresh`), so this
 * module never reads or stores a token. On a 401 it refreshes once and retries.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, timeoutMs = DEFAULT_TIMEOUT_MS, retryOn401 = true, headers, ...rest } = options;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const method = options.method ?? (body !== undefined ? "POST" : "GET");
  const multipart = body instanceof FormData;

  try {
    const response = await fetch(`${API_BASE}${path}`, {
      ...rest,
      method,
      credentials: "include",
      headers: {
        accept: "application/json",
        ...(body !== undefined && !multipart ? { "content-type": "application/json" } : {}),
        ...(headers ?? {}),
      },
      body: multipart ? body : body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
      cache: "no-store",
    });

    if (response.status === 401 && retryOn401) {
      const refreshed = await refreshSession();
      if (refreshed) {
        return request<T>(path, { ...options, retryOn401: false });
      }
    }

    if (!response.ok) {
      const payload = (await response.json().catch(() => null)) as {
        message?: string | string[];
        code?: string;
      } | null;
      const message = Array.isArray(payload?.message)
        ? payload.message.join(", ")
        : (payload?.message ?? `Request failed (${response.status})`);

      throw new ApiError(message, response.status, payload?.code);
    }

    if (response.status === 204) {
      return undefined as T;
    }

    return (await response.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

export function messageOf(caught: unknown, fallback: string): string {
  return caught instanceof Error ? caught.message : fallback;
}

// ---------------------------------------------------------------------------
// Shapes shared with the API
// ---------------------------------------------------------------------------

export type UserRole =
  "OWNER" | "MANAGER" | "PHARMACIST" | "CASHIER" | "SALESMAN" | "DELIVERY" | "SUPER_ADMIN";

export type UserStatus = "INVITED" | "ACTIVE" | "SUSPENDED";
export type BusinessType = "RETAIL" | "WHOLESALE" | "BOTH";

export interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface Tenant {
  id: string;
  name: string;
  slug: string;
  businessType: BusinessType;
  fbrIntegrationRequired: boolean;
  createdAt?: string;
  updatedAt?: string;
}

export interface SessionResponse {
  accessToken: string;
  refreshToken: string;
  accessExpiresIn: number;
  refreshExpiresIn: number;
  user: SessionUser;
  tenant: Tenant;
  permissions: string[];
  features: FeatureMap;
}

export interface MeResponse {
  user: SessionUser;
  tenant: Tenant;
  permissions: string[];
  features: FeatureMap;
}

export type FeatureKey = "retail.pos" | "wholesale.invoicing" | "prescriptions" | "reports.basic";
export type FeatureMap = Record<FeatureKey, boolean>;

export interface Branch {
  id: string;
  name: string;
  code: string;
  address: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface BranchAccess {
  branch: Pick<Branch, "id" | "code" | "name" | "isActive">;
}

export interface Member extends SessionUser {
  phone?: string | null;
  branchAccess?: BranchAccess[];
}

export interface RoleInfo {
  role: UserRole;
  label: string;
  permissions: string[];
}

export interface PermissionInfo {
  code: string;
  module: string;
  description: string;
}

export type DocumentType =
  "SALE" | "WSALE" | "PO" | "GRN" | "CREDIT_NOTE" | "CHALLAN" | "RECEIPT" | "TRANSFER";

export interface DocumentSequence {
  id: string;
  branchId: string;
  docType: DocumentType;
  fiscalYear: string;
  prefix: string;
  nextNo: number;
  padding: number;
  updatedAt: string;
  branch?: Pick<Branch, "code" | "name">;
}

export interface AllocatedNumber {
  branchId: string;
  docType: DocumentType;
  fiscalYear: string;
  prefix: string;
  number: string;
  sequenceNo: number;
}

export interface SignupInput {
  businessName: string;
  slug?: string;
  fullName: string;
  email: string;
  password: string;
  businessType?: BusinessType;
  fbrIntegrationRequired?: boolean;
}

// ---------------------------------------------------------------------------
// Endpoints
// ---------------------------------------------------------------------------

export const authApi = {
  signup: (input: SignupInput) =>
    request<SessionResponse>("/auth/signup", { method: "POST", body: input, retryOn401: false }),

  login: (input: { slug: string; email: string; password: string }) =>
    request<SessionResponse>("/auth/login", { method: "POST", body: input, retryOn401: false }),

  logout: () => request<{ ok: true }>("/auth/logout", { method: "POST", body: {} }),

  me: () => request<MeResponse>("/auth/me"),

  checkSlug: (slug: string) =>
    request<{ slug: string; available: boolean }>(
      `/auth/check-slug?slug=${encodeURIComponent(slug)}`,
      { retryOn401: false },
    ),

  forgotPassword: (input: { slug: string; email: string }) =>
    request<{ message: string; devToken?: string }>("/auth/forgot-password", {
      method: "POST",
      body: input,
      retryOn401: false,
    }),

  resetPassword: (input: { token: string; password: string }) =>
    request<{ message: string }>("/auth/reset-password", {
      method: "POST",
      body: input,
      retryOn401: false,
    }),

  acceptInvite: (input: { token: string; password: string; fullName?: string }) =>
    request<SessionResponse>("/auth/accept-invite", {
      method: "POST",
      body: input,
      retryOn401: false,
    }),
};

export const tenantApi = {
  updateSettings: (input: { businessType?: BusinessType; fbrIntegrationRequired?: boolean }) =>
    request<Tenant>("/tenant/settings", { method: "PATCH", body: input }),
};

export const branchApi = {
  list: () => request<{ branches: Branch[] }>("/branches"),
  create: (input: { name: string; code: string; address?: string; phone?: string }) =>
    request<Branch>("/branches", { method: "POST", body: input }),
  update: (
    id: string,
    input: Partial<{
      name: string;
      code: string;
      address: string;
      phone: string;
      isActive: boolean;
    }>,
  ) => request<Branch>(`/branches/${id}`, { method: "PATCH", body: input }),
};

export const memberApi = {
  list: () => request<{ members: Member[] }>("/tenant/members"),
  invite: (input: {
    email: string;
    fullName: string;
    phone: string;
    role: UserRole;
    branchIds?: string[];
  }) =>
    request<{ member: Member; inviteUrl: string }>("/tenant/members/invite", {
      method: "POST",
      body: input,
    }),
  update: (
    id: string,
    input: { fullName?: string; role?: UserRole; status?: UserStatus; branchIds?: string[] },
  ) => request<Member>(`/tenant/members/${id}`, { method: "PATCH", body: input }),
  remove: (id: string) => request<void>(`/tenant/members/${id}`, { method: "DELETE" }),
};

export const roleApi = {
  list: () => request<{ roles: RoleInfo[]; permissions: PermissionInfo[] }>("/roles"),
};

export const featuresApi = {
  list: () => request<{ features: FeatureMap; available: FeatureMap }>("/features"),
  toggle: (key: FeatureKey, enabled: boolean) =>
    request<{ features: FeatureMap }>("/features", { method: "PATCH", body: { key, enabled } }),
};

export const documentApi = {
  list: () => request<{ sequences: DocumentSequence[] }>("/document-sequences"),
  allocate: (input: {
    branchId: string;
    docType: DocumentType;
    prefix?: string;
    padding?: number;
  }) => request<AllocatedNumber>("/document-sequences/next", { method: "POST", body: input }),
};

export interface HealthResponse {
  status: "ok" | "degraded";
  service: string;
  version: string;
  uptimeSeconds: number;
  time: string;
  database: { ok: boolean; latencyMs: number };
}

export function getHealth(): Promise<HealthResponse> {
  return request<HealthResponse>("/health");
}
