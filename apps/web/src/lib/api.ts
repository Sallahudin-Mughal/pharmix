const API_BASE = "/api/v1";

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
  /** Disable for endpoints that handle their own authentication errors. */
  redirectOn401?: boolean;
}

let redirectingToLogin = false;
let sessionRefresh: Promise<boolean> | undefined;
let sessionRevision = 0;

async function withSessionLock<T>(work: () => Promise<T>): Promise<T> {
  return typeof navigator !== "undefined" && navigator.locks
    ? navigator.locks.request("pharmix-session", work)
    : work();
}

function refreshSession(): Promise<boolean> {
  sessionRefresh ??= withSessionLock(async () => {
    const response = await fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: "{}",
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    await response.body?.cancel();
    if (response.status === 401 || response.status === 403) return false;
    if (!response.ok) {
      throw new ApiError("Could not renew your session. Try again.", response.status);
    }
    sessionRevision++;
    return true;
  }).finally(() => {
    sessionRefresh = undefined;
  });
  return sessionRefresh;
}

/**
 * Single place the browser talks to the API.
 *
 * Auth lives in httpOnly cookies (`pharmix_access`, `pharmix_refresh`), so this
 * module never reads or stores a token. Expired access is renewed before a
 * protected request is retried once.
 */
export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { body, timeoutMs = DEFAULT_TIMEOUT_MS, redirectOn401 = true, headers, ...rest } = options;
  const revision = sessionRevision;
  const method = options.method ?? (body !== undefined ? "POST" : "GET");
  const multipart = body instanceof FormData;

  const send = () =>
    fetch(`${API_BASE}${path}`, {
      ...rest,
      method,
      credentials: "include",
      headers: {
        accept: "application/json",
        ...(body !== undefined && !multipart ? { "content-type": "application/json" } : {}),
        ...(headers ?? {}),
      },
      body: multipart ? body : body !== undefined ? JSON.stringify(body) : undefined,
      signal: rest.signal
        ? AbortSignal.any([rest.signal, AbortSignal.timeout(timeoutMs)])
        : AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });

  let response = await send();
  if (
    response.status === 401 &&
    redirectOn401 &&
    typeof window !== "undefined" &&
    !redirectingToLogin
  ) {
    if (revision !== sessionRevision || (await refreshSession())) {
      await response.body?.cancel();
      response = await send();
    }
  }
  if (
    response.status === 401 &&
    redirectOn401 &&
    !redirectingToLogin &&
    typeof window !== "undefined" &&
    window.location.pathname !== "/login"
  ) {
    redirectingToLogin = true;
    window.location.replace("/login");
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
  defaultWarrantyTerms?: string;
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
    request<SessionResponse>("/auth/signup", { method: "POST", body: input, redirectOn401: false }),

  login: (input: { slug: string; email: string; password: string }) =>
    request<SessionResponse>("/auth/login", { method: "POST", body: input, redirectOn401: false }),

  logout: () =>
    withSessionLock(() =>
      request<{ ok: true }>("/auth/logout", { method: "POST", body: {}, redirectOn401: false }),
    ),

  me: () => request<MeResponse>("/auth/me"),

  checkSlug: (slug: string) =>
    request<{ slug: string; available: boolean }>(
      `/auth/check-slug?slug=${encodeURIComponent(slug)}`,
      { redirectOn401: false },
    ),

  forgotPassword: (input: { slug: string; email: string }) =>
    request<{ message: string; devToken?: string }>("/auth/forgot-password", {
      method: "POST",
      body: input,
      redirectOn401: false,
    }),

  resetPassword: (input: { token: string; password: string }) =>
    request<{ message: string }>("/auth/reset-password", {
      method: "POST",
      body: input,
      redirectOn401: false,
    }),

  acceptInvite: (input: { token: string; password: string; fullName?: string }) =>
    request<SessionResponse>("/auth/accept-invite", {
      method: "POST",
      body: input,
      redirectOn401: false,
    }),
};

export const tenantApi = {
  updateSettings: (input: { fbrIntegrationRequired?: boolean; defaultWarrantyTerms?: string }) =>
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
  remove: (id: string) => request<Branch>(`/branches/${id}`, { method: "DELETE" }),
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
  renewInvite: (id: string) =>
    request<{ inviteUrl: string }>(`/tenant/members/${id}/invite-link`, { method: "POST" }),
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
