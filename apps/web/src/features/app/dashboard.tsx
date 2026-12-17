"use client";

import Link from "next/link";
import { LoadingSkeleton, Skeleton } from "@/components/ui/skeleton";
import { useEffect, useState } from "react";
import { ArrowRightIcon, DatabaseIcon, LayersIcon, UserIcon } from "@/components/ui/icons";
import { buttonClass } from "@/components/ui/button";
import { memberApi } from "@/lib/api";
import { catalog, groupKeys, groups, type Page, type References } from "../catalog/data";
import { DashboardQuickActions } from "./dashboard-quick-actions";
import { useSession } from "./session";
import { OverviewPanel } from "./overview";

export function Dashboard() {
  const { tenant, branches, activeBranch, can } = useSession();
  const medicines = can("catalog.view"),
    staff = can("member.view");
  const [page, setPage] = useState<Page | null>();
  const [lists, setLists] = useState<References | null>();
  const [team, setTeam] = useState<number | null>();
  const [version, reload] = useState(0);
  useEffect(() => {
    let live = true;
    if (medicines) {
      catalog
        .find("local", "", 0)
        .then((v) => {
          if (live) setPage(v);
        })
        .catch(() => {
          if (live) setPage(null);
        });
      catalog
        .references()
        .then((v) => {
          if (live) setLists(v);
        })
        .catch(() => {
          if (live) setLists(null);
        });
    }
    if (staff)
      memberApi
        .list()
        .then((v) => {
          if (live) setTeam(v.members.filter((m) => m.status === "ACTIVE").length);
        })
        .catch(() => {
          if (live) setTeam(null);
        });
    return () => {
      live = false;
    };
  }, [medicines, staff, version, tenant?.slug]);
  const metrics = [
    {
      label: "Medicines",
      value: page?.total,
      loading: page === undefined,
      href: "/app/catalog",
      Icon: DatabaseIcon,
      tone: "bg-cobalt-50 text-cobalt-700",
      visible: medicines,
    },
    {
      label: "Active branches",
      value: branches.length,
      href: "/app/branches",
      Icon: LayersIcon,
      tone: "bg-success-50 text-success-500",
      visible: can("branch.view"),
    },
    {
      label: "Active staff",
      value: team,
      loading: team === undefined,
      href: "/app/members",
      Icon: UserIcon,
      visible: staff,
      tone: "bg-warning-50 text-warning-500",
    },
  ].filter((m) => m.visible);
  const missing = lists ? groupKeys.filter((key) => !lists[key].length) : [];
  return (
    <div className="space-y-6">
      <DashboardQuickActions branch={activeBranch?.id} />
      {activeBranch && can("report.view") && (
        <OverviewPanel key={activeBranch.id} branch={activeBranch.id} />
      )}
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          {activeBranch && can("report.view") ? (
            <h2 className="text-h3 font-bold">Workspace</h2>
          ) : (
            <h1 className="text-h1 font-extrabold text-charcoal-900">Dashboard</h1>
          )}
          <p className="mt-1 text-small text-charcoal-600">{tenant?.name} · Pharmacy overview</p>
        </div>
        {medicines && (
          <Link href="/app/catalog" className={buttonClass("primary", "md")}>
            Medicine catalog <ArrowRightIcon className="size-4" />
          </Link>
        )}
      </header>
      {((medicines && (page === null || lists === null)) || (staff && team === null)) && (
        <p role="alert">
          Some dashboard data is unavailable.{" "}
          <button className="font-semibold text-cobalt-700" onClick={() => reload((v) => v + 1)}>
            Retry
          </button>
        </p>
      )}
      {!!metrics.length && (
        <div className="grid gap-4 sm:grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
          {metrics.map(({ label, value, href, Icon, tone, loading }) => (
            <Link
              key={href}
              href={href}
              className="surface flex items-center justify-between gap-3 p-5 hover:border-cobalt-500"
            >
              <div>
                <p className="text-small font-semibold text-charcoal-600">{label}</p>
                {loading ? (
                  <Skeleton className="mt-2 h-9 w-16" />
                ) : (
                  <p className="mt-2 text-3xl font-bold tabular-nums">{value ?? "-"}</p>
                )}
              </div>
              <span className={"rounded-xl p-3 " + tone}>
                <Icon className="size-6" />
              </span>
            </Link>
          ))}
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[1.4fr_1fr]">
        {medicines && (
          <section className="surface min-w-0 p-6">
            <h2 className="text-h3 font-bold">Medicine catalog</h2>
            {page === undefined ? (
              <LoadingSkeleton label="Loading medicines" columns={2} rows={3} className="mt-4" />
            ) : page?.items.length ? (
              <ul className="mt-4 divide-y divide-line-soft">
                {page.items.slice(0, 5).map((item) => (
                  <li
                    key={item.id}
                    className="flex items-center justify-between gap-3 py-3 text-small"
                  >
                    <div className="min-w-0 break-words">
                      <p className="font-semibold">
                        {item.brand} · {item.strength}
                      </p>
                      <p className="text-charcoal-600">
                        {item.generic} · {item.form}
                      </p>
                    </div>
                    <span className="font-semibold">
                      Rs {item.price} / {item.unit}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-small text-charcoal-600">
                {page === null ? "Catalog unavailable." : "No medicines in your catalog yet."}
              </p>
            )}
            {lists && (
              <div className="mt-5 border-t border-line-soft pt-5">
                <h3 className="font-semibold">Catalog setup</h3>
                {groupKeys.map((key) => (
                  <div className="mt-3 flex justify-between gap-3 text-small" key={key}>
                    <span>{groups[key]}</span>
                    <span className="font-semibold">{lists[key].length || "Not set up"}</span>
                  </div>
                ))}
                {can("catalog.manage") && (
                  <p className="mt-5 rounded-md bg-ivory-100 p-4 text-small">
                    {missing.length
                      ? "Open Lists in the medicine catalog to set up the missing entries before adding medicines."
                      : "Use Add medicine to enter one or more medicines or import a CSV file."}
                  </p>
                )}
              </div>
            )}
          </section>
        )}
        <section className="surface min-w-0 p-6">
          <h2 className="text-h3 font-bold">Working branch</h2>
          <p className="mt-4 font-semibold">{activeBranch?.name ?? "No active branch"}</p>
          <p className="text-small text-charcoal-600">
            {[activeBranch?.code, activeBranch?.address, activeBranch?.phone]
              .filter(Boolean)
              .join(" · ")}
          </p>
          <div className="mt-5 divide-y divide-line-soft border-t border-line-soft">
            {[
              ["branch.view", "branches", "Branch details"],
              ["member.view", "members", "Staff and roles"],
              ["document.sequence.view", "documents", "Document numbering"],
              ["settings.view", "settings", "Business settings"],
            ].map(
              ([permission, path, label]) =>
                can(permission) && (
                  <Link
                    key={path}
                    href={"/app/" + path}
                    className="flex items-center justify-between py-3 text-small font-semibold text-cobalt-700"
                  >
                    {label}
                    <ArrowRightIcon className="size-4" />
                  </Link>
                ),
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
