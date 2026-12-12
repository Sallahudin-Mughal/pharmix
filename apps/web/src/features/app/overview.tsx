"use client";
import Link from "next/link";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { ArrowRightIcon, DatabaseIcon, ShieldIcon, UserIcon } from "@/components/ui/icons";
import { memberApi, type Member } from "@/lib/api";
import { useSession } from "./session";

import { ROLE_LABEL } from "./staff";

const BUSINESS_LABEL: Record<string, string> = {
  RETAIL: "Retail pharmacy",
  WHOLESALE: "Wholesale distribution",
  BOTH: "Retail + wholesale",
};

export function Overview() {
  const { user, tenant, activeBranch, can } = useSession();
  const [members, setMembers] = useState<Member[] | null>(null);

  const canViewStaff = can("member.view");
  useEffect(() => {
    if (!canViewStaff) return;
    let active = true;
    memberApi
      .list()
      .then((result) => {
        if (active) setMembers(result.members);
      })
      .catch(() => {
        if (active) setMembers([]);
      });
    return () => {
      active = false;
    };
  }, [canViewStaff]);

  const firstName = user?.fullName.split(" ")[0] ?? "there";
  const ownerCount = members?.filter((member) => member.role === "OWNER").length ?? 0;

  return (
    <div className="space-y-8">
      <header>
        <p className="eyebrow">Workspace overview</p>
        <h1 className="mt-2 text-h1 font-extrabold text-charcoal-900">
          Good to see you, {firstName}.
        </h1>
        <p className="mt-2 max-w-xl text-body text-charcoal-600">
          This is {tenant?.name}. Stock, sales and accounts land here in the next phases; the tenant
          boundary is already live.
        </p>
      </header>

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        <section className="surface p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="eyebrow">Your pharmacy</p>
              <h2 className="mt-2 text-h2 font-bold text-charcoal-900">{tenant?.name}</h2>
            </div>
            <Badge tone="success">
              <span className="size-1.5 rounded-pill bg-success-500" aria-hidden="true" />
              Active
            </Badge>
          </div>

          <dl className="mt-6 grid grid-cols-2 gap-x-6 gap-y-4 border-t border-line-soft pt-5">
            <Detail label="Pharmacy code">
              <span className="font-mono text-[13px]">{tenant?.slug}</span>
            </Detail>
            <Detail label="Business type">
              {tenant ? (BUSINESS_LABEL[tenant.businessType] ?? tenant.businessType) : "—"}
            </Detail>
            <Detail label="FBR integration">
              {tenant?.fbrIntegrationRequired ? "Required" : "Not required"}
            </Detail>
            <Detail label="Your role">{user ? (ROLE_LABEL[user.role] ?? user.role) : "—"}</Detail>
            <Detail label="Working branch">
              {activeBranch ? `${activeBranch.code} · ${activeBranch.name}` : "—"}
            </Detail>
          </dl>

          <div className="mt-6 flex flex-wrap gap-3">
            {can("settings.view") ? (
              <Link href="/app/settings" className={buttonClass("secondary", "md")}>
                Business settings
                <ArrowRightIcon className="size-[18px]" />
              </Link>
            ) : null}
            {can("branch.view") ? (
              <Link href="/app/branches" className={buttonClass("ghost", "md")}>
                Branches
              </Link>
            ) : null}
            {canViewStaff ? (
              <Link href="/app/members" className={buttonClass("ghost", "md")}>
                View staff
              </Link>
            ) : null}
          </div>
        </section>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-1">
          {canViewStaff && (
            <div className="surface p-5">
              <div className="flex items-center justify-between">
                <span className="flex size-10 items-center justify-center rounded-md bg-ivory-200 text-charcoal-700">
                  <UserIcon className="size-[19px]" />
                </span>
                <span className="text-h2 font-bold tabular text-charcoal-900">
                  {members === null ? "—" : members.length}
                </span>
              </div>
              <p className="mt-4 text-[15px] font-semibold text-charcoal-900">Staff accounts</p>
              <p className="mt-1 text-small text-charcoal-600">
                {members === null
                  ? "Loading the team…"
                  : `${ownerCount} owner${ownerCount === 1 ? "" : "s"} · every account is tied to this pharmacy.`}
              </p>
            </div>
          )}

          <div className="surface p-5">
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-md bg-mist-100 text-cobalt-700">
                <ShieldIcon className="size-[19px]" />
              </span>
              <Badge tone="cobalt">Enforced</Badge>
            </div>
            <p className="mt-4 text-[15px] font-semibold text-charcoal-900">Row-level isolation</p>
            <p className="mt-1 text-small text-charcoal-600">
              The app role cannot read or write another pharmacy&apos;s rows, even with raw SQL.
            </p>
          </div>
        </div>
      </div>

      <section className="surface p-6">
        <div className="flex items-start gap-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-md bg-ivory-200 text-charcoal-700">
            <DatabaseIcon className="size-[19px]" />
          </span>
          <div className="min-w-0">
            <h2 className="text-[15px] font-semibold text-charcoal-900">
              One database, many pharmacies
            </h2>
            <p className="mt-1.5 max-w-2xl text-small leading-relaxed text-charcoal-600">
              Every table carries a tenant id and Postgres row-level security filters by
              <code className="mx-1 rounded-xs bg-ivory-200 px-1.5 py-0.5 font-mono text-[12px] text-charcoal-800">
                app.tenant_id
              </code>
              on every statement. Signing in as another pharmacy gives you a different set of rows —
              never a different database.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 truncate text-small font-semibold text-charcoal-800">{children}</dd>
    </div>
  );
}
