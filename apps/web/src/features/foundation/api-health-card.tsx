"use client";

import { useCallback, useEffect, useState } from "react";

import { ActivityIcon } from "@/components/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { getHealth, type HealthResponse } from "@/lib/api";

type State =
  | { kind: "loading" }
  | { kind: "ok"; health: HealthResponse }
  | { kind: "offline"; message: string };

export function ApiHealthCard() {
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const health = await getHealth();
      setState({ kind: "ok", health });
    } catch (error) {
      setState({ kind: "offline", message: (error as Error).message });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const reachable = state.kind === "ok";
  const healthy = reachable && state.health.status === "ok";
  const tone = !reachable ? "danger" : healthy ? "success" : "warning";
  const label = !reachable ? "not reachable" : healthy ? "healthy" : "degraded";

  return (
    <div className="surface overflow-hidden">
      <div className="flex items-center justify-between gap-4 border-b border-line-soft px-5 py-4">
        <div className="flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-pill bg-ivory-200 text-charcoal-700">
            <ActivityIcon className="size-[18px]" />
          </span>
          <div>
            <p className="text-[15px] font-semibold text-charcoal-900">Service health</p>
            <p className="tabular text-[12px] text-charcoal-500">Pharmix</p>
          </div>
        </div>

        <Badge tone={tone}>
          <span
            className={
              healthy
                ? "size-1.5 rounded-pill bg-success-500"
                : state.kind === "loading"
                  ? "size-1.5 rounded-pill bg-charcoal-400"
                  : reachable
                    ? "size-1.5 rounded-pill bg-warning-500"
                    : "size-1.5 rounded-pill bg-danger-500"
            }
          />
          {state.kind === "loading" ? "checking" : label}
        </Badge>
      </div>

      <div className="px-5 py-4">
        {state.kind === "loading" ? (
          <LoadingRegion label="Checking API health">
            <div className="space-y-2.5">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex justify-between gap-4">
                  <Skeleton className="h-3 w-24" />
                  <Skeleton className="h-3 w-32" />
                </div>
              ))}
            </div>
          </LoadingRegion>
        ) : state.kind === "ok" ? (
          <dl className="space-y-2.5 text-small">
            <div className="flex justify-between gap-4">
              <dt className="text-charcoal-600">Service</dt>
              <dd className="tabular font-medium text-charcoal-800">
                {state.health.service} · v{state.health.version}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-charcoal-600">Database</dt>
              <dd className="tabular font-medium text-charcoal-800">
                {state.health.database.ok ? `up · ${state.health.database.latencyMs} ms` : "down"}
              </dd>
            </div>
            <div className="flex justify-between gap-4">
              <dt className="text-charcoal-600">Uptime</dt>
              <dd className="tabular font-medium text-charcoal-800">
                {formatUptime(state.health.uptimeSeconds)}
              </dd>
            </div>
          </dl>
        ) : (
          <div className="space-y-3">
            <p className="text-small text-charcoal-600">
              Pharmix could not connect. Check your network and try again.
            </p>
            <p className="text-[12px] text-charcoal-500">{state.message}</p>
          </div>
        )}
      </div>

      <div className="border-t border-line-soft bg-ivory-50 px-5 py-3">
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          Check again
        </Button>
      </div>
    </div>
  );
}

function formatUptime(seconds: number): string {
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${seconds % 60}s`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}
