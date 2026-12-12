"use client";

import type { ReactNode } from "react";

import { useSession } from "./session";

/**
 * Defence in depth on top of the API guard: a direct URL to a screen the role
 * cannot use renders a short explanation instead of an empty page.
 */
export function PermissionGate({
  permission,
  children,
}: {
  permission: string;
  children: ReactNode;
}) {
  const { status, can } = useSession();

  if (status !== "ready") return null;

  if (!can(permission)) {
    return (
      <div className="surface mx-auto max-w-lg p-8 text-center">
        <p className="eyebrow">Restricted</p>
        <h1 className="mt-2 text-h2 font-bold text-charcoal-900">Not available for your role</h1>
        <p className="mt-2 text-small text-charcoal-600">
          Ask an owner or manager if you need access to this part of the workspace.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
