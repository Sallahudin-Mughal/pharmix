import Link from "next/link";

import { BrandLink } from "@/components/brand";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import {
  ActivityIcon,
  ArrowRightIcon,
  CheckIcon,
  DatabaseIcon,
  LayersIcon,
  ShieldIcon,
  SparkIcon,
  UserIcon,
} from "@/components/ui/icons";
import { ApiHealthCard } from "@/features/foundation/api-health-card";

const TENANCY_ITEMS = [
  {
    Icon: UserIcon,
    title: "Sign up a pharmacy",
    body: "One form creates the tenant, its owner account and the public directory entry. The code is unique across Pharmix.",
  },
  {
    Icon: ShieldIcon,
    title: "Slug + email sign-in",
    body: "The pharmacy code resolves the tenant before login, so email can be unique per pharmacy instead of globally.",
  },
  {
    Icon: DatabaseIcon,
    title: "Postgres row-level security",
    body: "Every tenant table is ENABLE + FORCE row-level security. The runtime role cannot bypass it.",
  },
  {
    Icon: ActivityIcon,
    title: "15-minute access, silent refresh",
    body: "Access tokens are short-lived JWTs in an httpOnly cookie; the refresh token is opaque and stored hashed.",
  },
  {
    Icon: SparkIcon,
    title: "Business settings",
    body: "Retail, wholesale or both, plus the FBR requirement — saved on the tenant and readable by later modules.",
  },
  {
    Icon: LayersIcon,
    title: "Audit trail per tenant",
    body: "Signups, sign-ins, refreshes and resets write to an audit log that is itself tenant-isolated.",
  },
] as const;

export function HomeBoard() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line-soft/80 bg-ivory-100/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-6 sm:px-6">
          <BrandLink />

          <nav className="hidden items-center gap-7 md:flex">
            <Link
              href="/design"
              className="text-small font-medium text-charcoal-600 transition-colors hover:text-charcoal-900"
            >
              Design system
            </Link>
            <a
              href="#health"
              className="text-small font-medium text-charcoal-600 transition-colors hover:text-charcoal-900"
            >
              Health
            </a>
            <a
              href="#status"
              className="text-small font-medium text-charcoal-600 transition-colors hover:text-charcoal-900"
            >
              Features
            </a>
          </nav>

          <div className="flex shrink-0 items-center gap-1 whitespace-nowrap sm:gap-2">
            <Link href="/login" className={buttonClass("ghost", "sm")}>
              Sign in
            </Link>
            <Link href="/signup" className={buttonClass("primary", "sm")}>
              <span className="sm:hidden">Sign up</span>
              <span className="hidden sm:inline">Create pharmacy</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 sm:px-6">
        <section className="pb-14 pt-16 sm:pb-20 sm:pt-24">
          <p className="eyebrow">Pharmacy management · retail + wholesale</p>

          <h1 className="mt-4 max-w-3xl text-display font-extrabold text-charcoal-900">
            Calm software for the busiest counter in the market.
          </h1>

          <p className="mt-5 max-w-xl text-body text-charcoal-600">
            Pharmix keeps stock, sales and accounts in one place. Every pharmacy signs in to its own
            workspace — one shared database, one row-level boundary, no mixing.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/login" className={buttonClass("primary", "md")}>
              Sign in to your pharmacy
              <ArrowRightIcon className="size-[18px]" />
            </Link>
            <Link href="/signup" className={buttonClass("mist", "md")}>
              Create a pharmacy
            </Link>
          </div>

          <dl className="mt-12 grid max-w-2xl grid-cols-2 gap-x-8 gap-y-5 border-t border-line-soft pt-6 sm:grid-cols-3">
            <Meta label="Tenancy" value="shared DB + RLS" />
            <Meta label="Auth" value="JWT · httpOnly cookies" />
            <Meta label="Money" value="PKR · paisa BigInt" />
          </dl>
        </section>

        <Section
          id="status"
          eyebrow="Access and security"
          title="Two pharmacies, one database, zero leaks"
          lead="Sign-up, login, reset and settings all run against the real API and an isolated Postgres cluster on port 5433."
        >
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {TENANCY_ITEMS.map((item) => (
              <li key={item.title} className="surface flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex size-10 items-center justify-center rounded-md bg-ivory-200 text-charcoal-700">
                    <item.Icon className="size-[19px]" />
                  </span>
                  <Badge tone="success">
                    <CheckIcon className="size-3.5" />
                    live
                  </Badge>
                </div>
                <h3 className="mt-4 text-[15px] font-semibold text-charcoal-900">{item.title}</h3>
                <p className="mt-1.5 text-small leading-relaxed text-charcoal-600">{item.body}</p>
              </li>
            ))}
          </ul>
        </Section>

        <div className="rule" />

        <Section
          eyebrow="Tenant boundary"
          title="The workspace is the login, not a subdomain"
          lead="A pharmacy code resolves the tenant, then every query carries app.tenant_id into Postgres."
        >
          <div className="grid items-start gap-8 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-5">
              <p className="text-body text-charcoal-600">
                Sign in with a pharmacy code, email and password at <Code>/login</Code>. Create a
                second pharmacy at <Code>/signup</Code> and the two workspaces never see each other
                — through the API or with direct SQL as <Code>pharma_app</Code>.
              </p>
              <ul className="space-y-3 text-small text-charcoal-700">
                <Bullet>
                  Public directory rows hold the slug and tenant id only — no email, no password
                  material.
                </Bullet>
                <Bullet>
                  Refresh and reset tokens are opaque and stored as SHA-256 hashes; resetting a
                  password revokes every session.
                </Bullet>
                <Bullet>
                  Login is throttled per pharmacy code and email, and every attempt is audited.
                </Bullet>
              </ul>
            </div>
            <ApiHealthCard />
          </div>
        </Section>
      </main>

      <footer className="mt-8 border-t border-line-soft bg-ivory-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-8 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <BrandLink />
          <div className="flex flex-wrap items-center gap-5 text-small">
            <Link href="/design" className="font-medium text-charcoal-600 hover:text-charcoal-900">
              Design system
            </Link>
            <Link href="/login" className="font-medium text-charcoal-600 hover:text-charcoal-900">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="eyebrow">{label}</dt>
      <dd className="mt-1 text-small font-semibold text-charcoal-800">{value}</dd>
    </div>
  );
}

function Bullet({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-2.5">
      <span className="mt-[7px] size-1.5 shrink-0 rounded-pill bg-cobalt-500" aria-hidden="true" />
      <span>{children}</span>
    </li>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded-xs bg-ivory-200 px-1.5 py-0.5 font-mono text-[12px] text-charcoal-800">
      {children}
    </code>
  );
}
