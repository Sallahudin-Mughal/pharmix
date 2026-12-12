"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

import { BrandLink } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ActivityIcon,
  ArrowRightIcon,
  LayersIcon,
  ShieldIcon,
  UserIcon,
} from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { useSession } from "./session";
import { initials, ROLE_LABEL } from "./staff";

interface NavItem {
  href: string;
  label: string;
  description: string;
  Icon: (props: { className?: string }) => ReactNode;
  permission?: string;
}

const NAV: NavItem[] = [
  {
    href: "/app",
    label: "Overview",
    description: "Workspace at a glance",
    Icon: ActivityIcon,
  },
  {
    href: "/app/branches",
    label: "Branches",
    description: "Locations and counters",
    Icon: LayersIcon,
    permission: "branch.view",
  },
  {
    href: "/app/members",
    label: "Staff",
    description: "Roles and branch access",
    Icon: UserIcon,
    permission: "member.view",
  },
  {
    href: "/app/documents",
    label: "Numbering",
    description: "Document sequences",
    Icon: ArrowRightIcon,
    permission: "document.sequence.view",
  },
  {
    href: "/app/settings",
    label: "Settings",
    description: "Business profile",
    Icon: ShieldIcon,
    permission: "settings.view",
  },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { status, user, tenant, branches, activeBranch, error, can, setBranch, refresh, signOut } =
    useSession();

  if (status === "loading") {
    return <SessionSkeleton />;
  }

  if (status === "unauthenticated") {
    return (
      <div className="flex min-h-dvh items-center justify-center px-6">
        <div className="surface max-w-sm p-6 text-center">
          <p className="text-h3 font-semibold text-charcoal-900">Signed out</p>
          <p className="mt-2 text-small text-charcoal-600">Taking you to the sign-in page…</p>
          <Link
            href="/login"
            className="mt-4 inline-block text-small font-semibold text-cobalt-600 hover:text-cobalt-700"
          >
            Sign in
          </Link>
        </div>
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="flex min-h-dvh items-center justify-center px-6">
        <div className="surface max-w-sm p-6">
          <p className="text-h3 font-semibold text-charcoal-900">Could not load your workspace</p>
          <p className="mt-2 text-small text-charcoal-600">{error}</p>
          <Button className="mt-4 w-full" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  const items = NAV.filter((item) => !item.permission || can(item.permission));

  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-line-soft bg-ivory-50 lg:flex">
        <div className="flex h-16 items-center border-b border-line-soft px-5">
          <BrandLink href="/app" />
        </div>

        <div className="border-b border-line-soft px-5 py-4">
          <p className="truncate text-small font-semibold text-charcoal-900">{tenant?.name}</p>
          <p className="truncate font-mono text-[12px] text-charcoal-500">{tenant?.slug}</p>
        </div>

        <nav aria-label="Workspace" className="flex-1 overflow-y-auto px-3 py-4">
          <ul className="space-y-1">
            {items.map(({ href, label, description, Icon }) => {
              const active = href === "/app" ? pathname === "/app" : pathname.startsWith(href);
              return (
                <li key={href}>
                  <Link
                    href={href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2.5 transition duration-fast ease-soft",
                      active
                        ? "bg-charcoal-900 text-ivory-50"
                        : "text-charcoal-700 hover:bg-ivory-200",
                    )}
                  >
                    <Icon className="size-[18px] shrink-0" />
                    <span className="min-w-0">
                      <span className="block text-small font-semibold">{label}</span>
                      <span
                        className={cn(
                          "block truncate text-[11px]",
                          active ? "text-ivory-200" : "text-charcoal-500",
                        )}
                      >
                        {description}
                      </span>
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="border-t border-line-soft p-4">
          <div className="flex items-center gap-3">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-pill bg-ivory-300 text-[12px] font-bold text-charcoal-700"
              aria-hidden="true"
            >
              {initials(user?.fullName ?? "")}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-small font-semibold text-charcoal-900">
                {user?.fullName}
              </p>
              <p className="truncate text-[12px] text-charcoal-500">
                {user ? (ROLE_LABEL[user.role] ?? user.role) : ""}
              </p>
            </div>
          </div>
          <Button variant="ghost" size="sm" className="mt-2 w-full" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
      </aside>

      <header className="sticky top-0 z-30 border-b border-line-soft/80 bg-ivory-100/90 backdrop-blur lg:hidden">
        <div className="flex h-16 items-center justify-between gap-3 px-4">
          <BrandLink href="/app" />
          <Button variant="ghost" size="sm" onClick={() => void signOut()}>
            Sign out
          </Button>
        </div>
        <nav
          aria-label="Workspace"
          className="flex flex-wrap items-center justify-evenly gap-1 px-2 pb-2 sm:justify-start sm:px-4"
        >
          {items.map(({ href, label }) => {
            const active = href === "/app" ? pathname === "/app" : pathname.startsWith(href);
            return (
              <Link
                key={href}
                href={href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "whitespace-nowrap rounded-md px-1.5 py-2 text-[12px] font-semibold sm:px-3 sm:text-small",
                  active ? "bg-charcoal-900 text-ivory-50" : "text-charcoal-600",
                )}
              >
                {label}
              </Link>
            );
          })}
        </nav>
      </header>

      <div className="border-b border-line-soft bg-ivory-50/70">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 max-w-full items-center gap-3">
            <span className="eyebrow hidden sm:block">Working branch</span>
            {branches.length > 0 ? (
              <select
                aria-label="Working branch"
                value={activeBranch?.id ?? ""}
                onChange={(event) => setBranch(event.target.value)}
                className="h-9 min-w-0 max-w-full rounded-md border border-line-strong bg-white px-3 text-small font-semibold text-charcoal-800 shadow-xs focus:border-cobalt-500 focus:outline-none focus:ring-4 focus:ring-cobalt-50"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.code} · {branch.name}
                  </option>
                ))}
              </select>
            ) : (
              <Badge tone="neutral">No branch yet</Badge>
            )}
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden text-right sm:block">
              <p className="truncate text-small font-semibold text-charcoal-800">
                {user?.fullName}
              </p>
              <p className="text-[12px] text-charcoal-500">
                {user ? (ROLE_LABEL[user.role] ?? user.role) : ""}
              </p>
            </div>
          </div>
        </div>
      </div>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-8 sm:px-6 sm:py-10">{children}</main>
    </div>
  );
}

function SessionSkeleton() {
  return (
    <div className="min-h-dvh lg:pl-64">
      <div className="fixed inset-y-0 left-0 hidden w-64 border-r border-line-soft bg-ivory-50 lg:block" />
      <div className="h-16 border-b border-line-soft/80 bg-ivory-100/85 lg:hidden" />
      <div className="mx-auto max-w-6xl animate-pulse px-6 py-10">
        <div className="h-7 w-52 rounded-md bg-ivory-300" />
        <div className="mt-3 h-4 w-80 rounded-md bg-ivory-300" />
        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <div className="h-36 rounded-xl bg-ivory-300/70" />
          <div className="h-36 rounded-xl bg-ivory-300/70" />
          <div className="h-36 rounded-xl bg-ivory-300/70" />
        </div>
      </div>
    </div>
  );
}
