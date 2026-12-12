"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

import {
  ApiError,
  authApi,
  branchApi,
  type Branch,
  type FeatureMap,
  type SessionUser,
  type Tenant,
} from "@/lib/api";

type Status = "loading" | "ready" | "unauthenticated" | "error";

interface SessionValue {
  status: Status;
  user: SessionUser | null;
  tenant: Tenant | null;
  permissions: string[];
  features: FeatureMap;
  allBranches: Branch[];
  branches: Branch[];
  activeBranch: Branch | null;
  error: string | null;
  can: (permission: string) => boolean;
  setBranch: (branchId: string) => void;
  /** Re-read `/auth/me`, e.g. after settings change. */
  refresh: () => Promise<void>;
  signOut: () => Promise<void>;
}

const DEFAULT_FEATURES: FeatureMap = {
  "retail.pos": false,
  "wholesale.invoicing": false,
  prescriptions: false,
  "reports.basic": false,
};

const SessionContext = createContext<SessionValue | null>(null);

function branchStorageKey(tenantId: string): string {
  return `pharmix:branch:${tenantId}`;
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("loading");
  const [user, setUser] = useState<SessionUser | null>(null);
  const [tenant, setTenant] = useState<Tenant | null>(null);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [features, setFeatures] = useState<FeatureMap>(DEFAULT_FEATURES);
  const [allBranches, setBranches] = useState<Branch[]>([]);
  const [activeBranchId, setActiveBranchId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [me, branchResult] = await Promise.all([authApi.me(), branchApi.list()]);
      setUser(me.user);
      setTenant(me.tenant);
      setPermissions(me.permissions);
      setFeatures(me.features);

      const active = branchResult.branches.filter((branch) => branch.isActive);
      setBranches(branchResult.branches);

      const stored =
        typeof window === "undefined"
          ? null
          : window.localStorage.getItem(branchStorageKey(me.tenant.id));
      setActiveBranchId(
        stored && active.some((branch) => branch.id === stored) ? stored : (active[0]?.id ?? null),
      );

      setStatus("ready");
      setError(null);
    } catch (caught) {
      if (caught instanceof ApiError && caught.status === 401) {
        setUser(null);
        setTenant(null);
        setStatus("unauthenticated");
        router.replace("/login");
        return;
      }

      setError(caught instanceof Error ? caught.message : "Could not load your session.");
      setStatus("error");
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  const signOut = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // The local session is cleared either way; an unreachable API must not
      // trap the user inside the app.
    } finally {
      setUser(null);
      setTenant(null);
      setPermissions([]);
      setBranches([]);
      setStatus("unauthenticated");
      router.replace("/login");
    }
  }, [router]);

  const can = useCallback((permission: string) => permissions.includes(permission), [permissions]);

  const setBranch = useCallback(
    (branchId: string) => {
      setActiveBranchId(branchId);
      if (tenant) window.localStorage.setItem(branchStorageKey(tenant.id), branchId);
    },
    [tenant],
  );

  const branches = useMemo(() => allBranches.filter((branch) => branch.isActive), [allBranches]);
  const activeBranch = branches.find((branch) => branch.id === activeBranchId) ?? null;

  const value = useMemo<SessionValue>(
    () => ({
      status,
      user,
      tenant,
      permissions,
      features,
      allBranches,
      branches,
      activeBranch,
      error,
      can,
      setBranch,
      refresh: load,
      signOut,
    }),
    [
      status,
      user,
      tenant,
      permissions,
      features,
      allBranches,
      branches,
      activeBranch,
      error,
      can,
      setBranch,
      load,
      signOut,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionValue {
  const value = useContext(SessionContext);
  if (!value) {
    throw new Error("useSession must be used inside <SessionProvider>.");
  }
  return value;
}
