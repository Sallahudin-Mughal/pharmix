"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceSkeleton } from "./workspace-skeleton";
import { Suspense, useEffect, useRef, useState, type ReactNode } from "react";

import { BrandLink } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ActivityIcon,
  HomeIcon,
  ArchiveIcon,
  ChevronIcon,
  LedgerIcon,
  ArrowRightIcon,
  LayersIcon,
  DatabaseIcon,
  ShieldIcon,
  UserIcon,
  UsersIcon,
} from "@/components/ui/icons";

const BookIcon = ({ className }: { className?: string }) => (
  <svg
    className={className}
    viewBox="0 0 24 24"
    aria-hidden="true"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
    <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2Z" />
  </svg>
);
import { cn } from "@/lib/cn";
import {
  purchaseTabFromQuery,
  purchaseTabHref,
  purchaseTabs,
  purchasingPath,
} from "../purchasing/navigation";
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
    label: "Dashboard",
    description: "Workspace at a glance",
    Icon: HomeIcon,
  },
  {
    href: "/app/pos",
    label: "Retail POS",
    description: "Billing and payments",
    Icon: ActivityIcon,
    permission: "sale.create",
  },
  {
    href: "/app/wholesale",
    label: "Wholesale invoicing",
    description: "Customer invoices and bulk sales",
    Icon: LedgerIcon,
    permission: "sale.create",
  },
  {
    href: "/app/catalog",
    label: "Medicines",
    description: "Catalog and tax rules",
    Icon: DatabaseIcon,
    permission: "catalog.view",
  },
  {
    href: "/app/customers",
    label: "Customers",
    description: "Credit, ledgers and licences",
    Icon: UsersIcon,
    permission: "customer.view",
  },
  {
    href: "/app/pricing",
    label: "Pricing & schemes",
    description: "Wholesale rates and bonuses",
    Icon: LayersIcon,
    permission: "pricing.manage",
  },
  {
    href: purchasingPath,
    label: "Purchasing",
    description: "Suppliers, orders and receipts",
    Icon: LedgerIcon,
    permission: "purchase.manage",
  },
  {
    href: "/app/stocks",
    label: "Stocks",
    description: "Goods receipts and stock receiving",
    Icon: ArchiveIcon,
    permission: "purchase.manage",
  },
  {
    href: "/app/ledger",
    label: "Ledger",
    description: "Supplier balances and entries",
    Icon: BookIcon,
    permission: "purchase.manage",
  },
  {
    href: "/app/inventory",
    label: "Inventory",
    description: "Stock, expiry and counts",
    Icon: ArchiveIcon,
    permission: "stock.view",
  },
  {
    href: "/app/reports",
    label: "Reports",
    description: "Sales, profit and stock",
    Icon: ({ className }) => (
      <svg
        className={className}
        viewBox="0 0 24 24"
        aria-hidden="true"
        stroke="currentColor"
        fill="none"
        strokeWidth="1.8"
        strokeLinecap="round"
      >
        <path d="M3 3v18h18M8 16v-5m5 5V5m5 11V8" />
      </svg>
    ),
    permission: "report.view",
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
    href: "/app/onboarding",
    label: "Setup & access",
    description: "Opening data and support history",
    Icon: LayersIcon,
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
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [purchasingOpen, setPurchasingOpen] = useState(true);
  const showPurchasing = purchasingOpen && (!collapsed || drawer);
  const opener = useRef<HTMLButtonElement>(null);
  const closer = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!drawer) return;
    const desktop = window.matchMedia("(min-width: 1024px)");
    const close = () => setDrawer(false);
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closer.current?.focus({ preventScroll: true });
    desktop.addEventListener("change", close);
    window.addEventListener("keydown", escape);
    return () => {
      document.body.style.overflow = previous;
      desktop.removeEventListener("change", close);
      window.removeEventListener("keydown", escape);
      opener.current?.focus({ preventScroll: true });
    };
  }, [drawer]);
  const {
    status,
    user,
    tenant,
    branches,
    activeBranch,
    error,
    can,
    setBranch,
    refresh,
    signOut,
    features,
  } = useSession();

  if (status === "loading") {
    return <SessionSkeleton pathname={pathname} collapsed={collapsed} />;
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

  const pharmacyName = (
    <Link
      href="/app"
      title={tenant?.name}
      className="min-w-0 truncate text-sm font-bold text-charcoal-900 hover:text-cobalt-700 lg:max-w-[22vw] lg:text-base"
    >
      {tenant?.name || "Pharmix"}
    </Link>
  );

  const signOutButton = (
    <Button
      variant="ghost"
      size="sm"
      aria-label="Sign out"
      title="Sign out"
      className="shrink-0 bg-danger-500 !text-white shadow-xs hover:!bg-danger-500 hover:brightness-90 active:brightness-75"
      onClick={() => void signOut()}
    >
      <svg
        aria-hidden="true"
        className="size-4 shrink-0"
        viewBox="0 0 24 24"
        stroke="currentColor"
        strokeWidth="1.8"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5" />
      </svg>
      <span className="hidden min-[360px]:inline">Sign out</span>
    </Button>
  );

  const items = NAV.filter(
    (item) =>
      (!item.permission || can(item.permission)) &&
      (item.href !== "/app/onboarding" || user?.role === "OWNER") &&
      (item.href !== "/app/pos" || features["retail.pos"]) &&
      (item.href !== "/app/wholesale" || features["wholesale.invoicing"]),
  );

  return (
    <div
      className={cn(
        "workspace min-h-dvh transition-[padding] duration-300 ease-in-out motion-reduce:transition-none",
        collapsed ? "lg:pl-[72px]" : "lg:pl-64",
      )}
    >
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <div
        aria-hidden="true"
        onClick={() => setDrawer(false)}
        className={cn(
          "fixed inset-0 z-30 bg-slate-950/30 transition-opacity duration-300 motion-reduce:transition-none lg:hidden",
          !drawer && "pointer-events-none opacity-0",
        )}
      />
      <aside
        id="workspace-sidebar"
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 max-w-full flex-col border-r border-line-soft bg-ivory-50 overflow-hidden transition-[width,transform,visibility] duration-300 ease-in-out motion-reduce:transition-none",
          drawer ? "visible translate-x-0" : "invisible -translate-x-full",
          "lg:visible lg:translate-x-0",
          collapsed && "lg:w-[72px]",
        )}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line-soft px-5">
          <div className={collapsed ? "lg:hidden" : undefined} onClick={() => setDrawer(false)}>
            <BrandLink href="/app" />
          </div>
          {collapsed && (
            <div className="hidden lg:block">
              <BrandLink href="/app" iconOnly />
            </div>
          )}
          <button
            ref={closer}
            aria-label="Close sidebar"
            className="sidebar-control lg:hidden"
            onClick={() => setDrawer(false)}
          >
            <ArrowRightIcon className="rotate-180" />
          </button>
        </div>

        <nav
          aria-label="Workspace"
          className="sidebar-scroll flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-3 py-4"
        >
          <ul className="space-y-1">
            {items.map(({ href, label, description, Icon }) => {
              const group =
                href === "/app" ? "Workspace" : href === "/app/branches" ? "Management" : "";
              const active = href === "/app" ? pathname === "/app" : pathname.startsWith(href);
              const purchasing = href === purchasingPath;
              const itemClass = cn(
                "flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 transition duration-fast ease-soft",
                collapsed && "lg:justify-center lg:px-0 lg:py-3",
                active
                  ? "bg-cobalt-50 text-cobalt-700"
                  : "text-charcoal-600 hover:bg-ivory-100 hover:text-charcoal-900",
              );
              const itemContent = (
                <>
                  <Icon className="size-[18px] shrink-0" />
                  <span className={cn("min-w-0 whitespace-nowrap", collapsed && "lg:hidden")}>
                    <span className="block text-small font-semibold">{label}</span>
                  </span>
                </>
              );
              return (
                <li key={href}>
                  {group && (
                    <p
                      className={cn(
                        "eyebrow px-3 pb-2",
                        href !== "/app" && "mt-5",
                        collapsed && "lg:hidden",
                      )}
                    >
                      {group}
                    </p>
                  )}
                  {purchasing ? (
                    <>
                      <button
                        type="button"
                        aria-label={label}
                        aria-expanded={showPurchasing}
                        aria-controls="workspace-purchasing-sections"
                        title={collapsed ? label : description}
                        className={cn(itemClass, "w-full text-left")}
                        onClick={() => {
                          if (collapsed && !drawer) setCollapsed(false);
                          setPurchasingOpen(!showPurchasing);
                        }}
                      >
                        {itemContent}
                        <ChevronIcon
                          className={cn(
                            "ml-auto size-4 shrink-0 motion-safe:transition-transform",
                            showPurchasing && "rotate-90",
                            collapsed && "lg:hidden",
                          )}
                        />
                      </button>
                      <Suspense fallback={null}>
                        <PurchasingSubnav
                          active={active}
                          open={showPurchasing}
                          onNavigate={() => setDrawer(false)}
                        />
                      </Suspense>
                    </>
                  ) : (
                    <Link
                      href={href}
                      onClick={() => setDrawer(false)}
                      aria-label={label}
                      title={collapsed ? label : description}
                      aria-current={active ? "page" : undefined}
                      className={itemClass}
                    >
                      {itemContent}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="shrink-0 border-t border-line-soft p-4 lg:hidden">
          <div title={user?.fullName} className="flex items-center gap-3">
            <span
              className="flex size-9 shrink-0 items-center justify-center rounded-pill bg-ivory-300 text-[12px] font-bold text-charcoal-700"
              aria-hidden="true"
            >
              {initials(user?.fullName ?? "")}
            </span>
            <div className={cn("min-w-0 flex-1", collapsed && "lg:hidden")}>
              <p className="truncate text-small font-semibold text-charcoal-900">
                {user?.fullName}
              </p>
              <p className="truncate text-[12px] text-charcoal-500">
                {user ? (ROLE_LABEL[user.role] ?? user.role) : ""}
              </p>
            </div>
          </div>
        </div>
      </aside>

      <div inert={drawer}>
        <button
          aria-controls="workspace-sidebar"
          aria-expanded={!collapsed}
          aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          className={cn(
            "sidebar-control fixed top-3.5 z-50 hidden shadow-sm transition-transform duration-300 ease-in-out motion-reduce:transition-none lg:flex",
            "left-2",
            collapsed ? "translate-x-2.5" : "translate-x-[12.75rem]",
          )}
          onClick={() => setCollapsed(!collapsed)}
        >
          <ArrowRightIcon
            className={cn(
              "size-4 transition-transform duration-300 motion-reduce:transition-none",
              !collapsed && "rotate-180",
            )}
          />
        </button>
        <header className="sticky top-0 z-[25] flex h-16 items-center gap-3 border-b border-line-soft bg-white px-4 lg:hidden">
          <button
            ref={opener}
            className="sidebar-control"
            aria-controls="workspace-sidebar"
            aria-expanded={drawer}
            aria-label="Open sidebar"
            onClick={() => setDrawer(true)}
          >
            <svg
              viewBox="0 0 24 24"
              width="18"
              height="18"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>
          {pharmacyName}
          <div className="ml-auto shrink-0">{signOutButton}</div>
        </header>
        <div className="sticky top-16 z-[25] border-b border-line-soft bg-white shadow-xs lg:top-0">
          <div
            className={cn(
              "mx-auto flex max-w-[1540px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 xl:px-8",
            )}
          >
            <div className="flex min-w-0 max-w-full items-center gap-3">
              <div className="hidden min-w-0 items-center border-r border-line-soft pr-4 lg:flex">
                {pharmacyName}
              </div>
              <span className="hidden text-small font-semibold text-charcoal-600 sm:block">
                Branch
              </span>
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

            <div className="hidden min-w-0 items-center gap-3 sm:flex">
              <div className="min-w-0 text-right">
                <p className="truncate text-small font-semibold text-charcoal-800">
                  {user?.fullName}
                </p>
                <p className="text-[12px] text-charcoal-500">
                  {user ? (ROLE_LABEL[user.role] ?? user.role) : ""}
                </p>
              </div>
              <span className="grid size-9 shrink-0 place-items-center rounded-full bg-cobalt-50 text-small font-bold text-cobalt-700">
                {initials(user?.fullName ?? "")}
              </span>
              <div className="hidden border-l border-line-soft pl-3 lg:block">{signOutButton}</div>
            </div>
          </div>
        </div>

        <main
          key={pathname}
          id="main"
          className="mx-auto w-full max-w-[1540px] px-4 py-6 motion-safe:animate-[panel-in_280ms_ease-out] sm:px-6 xl:px-8"
        >
          {children}
        </main>
      </div>
    </div>
  );
}

function PurchasingSubnav({
  active,
  open,
  onNavigate,
}: {
  active: boolean;
  open: boolean;
  onNavigate: () => void;
}) {
  const tab = purchaseTabFromQuery(useSearchParams().get("tab"));

  return (
    <ul
      id="workspace-purchasing-sections"
      aria-label="Purchasing sections"
      hidden={!open}
      className="ml-5 mt-1 space-y-1 border-l border-line-soft pl-2"
    >
      {purchaseTabs.map((label) => {
        const selected = active && tab === label;
        return (
          <li key={label}>
            <Link
              href={purchaseTabHref(label)}
              onClick={onNavigate}
              aria-current={selected ? "page" : undefined}
              className={cn(
                "flex min-h-9 items-center rounded-md px-3 py-1.5 text-small transition-colors",
                selected
                  ? "bg-cobalt-50 text-cobalt-700"
                  : "text-charcoal-600 hover:bg-ivory-100 hover:text-charcoal-900",
              )}
            >
              {label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function SessionSkeleton({ pathname, collapsed }: { pathname: string; collapsed: boolean }) {
  return (
    <div className={collapsed ? "min-h-dvh lg:pl-[72px]" : "min-h-dvh lg:pl-64"}>
      <div
        aria-hidden="true"
        className={`fixed inset-y-0 left-0 hidden flex-col gap-4 border-r border-line-soft bg-ivory-50 p-4 lg:flex ${collapsed ? "w-[72px] items-center" : "w-64"}`}
      >
        <Skeleton className={collapsed ? "size-8" : "mb-5 h-9 w-32"} />
        {Array.from({ length: 7 }, (_, item) => (
          <div key={item} className="flex h-8 items-center gap-3">
            <Skeleton className="size-5" />
            {!collapsed && <Skeleton className="h-3 w-24" />}
          </div>
        ))}
      </div>
      <div
        aria-hidden="true"
        className="flex h-16 items-center justify-between border-b border-line-soft bg-ivory-50 px-4 sm:px-6"
      >
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-9 w-20" />
      </div>
      <main id="main" className="mx-auto w-full max-w-[1540px] px-4 py-6 sm:px-6 xl:px-8">
        <WorkspaceSkeleton pathname={pathname} />
      </main>
    </div>
  );
}
