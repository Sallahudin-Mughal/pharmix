import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { Section } from "@/components/ui/section";
import {
  ArrowRightIcon,
  DatabaseIcon,
  LayersIcon,
  ShieldIcon,
  SparkIcon,
  ActivityIcon,
} from "@/components/ui/icons";
import { ApiHealthCard } from "./api-health-card";

const FOUNDATION_ITEMS = [
  {
    Icon: LayersIcon,
    title: "Monorepo",
    body: "pnpm workspaces + Turborepo. Web, API and shared packages build as one graph.",
    status: "ready",
  },
  {
    Icon: ActivityIcon,
    title: "API skeleton",
    body: "NestJS with /api/v1/health, JSON logs, one error shape and a request id on every call.",
    status: "ready",
  },
  {
    Icon: DatabaseIcon,
    title: "Prisma + Postgres",
    body: "Schema, first migration and a separate owner vs runtime role for row-level security.",
    status: "ready",
  },
  {
    Icon: SparkIcon,
    title: "Money in paisa",
    body: "BigInt everywhere, tax and discount rounding tested, JSON boundary converts safely.",
    status: "ready",
  },
  {
    Icon: ShieldIcon,
    title: "Files & jobs",
    body: "StorageService sniffs file signatures; JobService always carries a tenant id.",
    status: "ready",
  },
  {
    Icon: ArrowRightIcon,
    title: "CI pipeline",
    body: "Lint, typecheck, tests and build on every push, with a Postgres service container.",
    status: "configured",
  },
] as const;

export function FoundationBoard() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line-soft/80 bg-ivory-100/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-[17px] font-bold tracking-tight text-charcoal-900">Pharmix</span>
          </Link>

          <nav className="hidden items-center gap-7 sm:flex">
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
              Phase 1
            </a>
          </nav>

          <Badge tone="cobalt">Phase 1 · Foundation</Badge>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6">
        <section className="pb-14 pt-16 sm:pb-20 sm:pt-24">
          <p className="eyebrow">Pharmacy management · retail + wholesale</p>

          <h1 className="mt-4 max-w-3xl text-display font-extrabold text-charcoal-900">
            Calm software for the busiest counter in the market.
          </h1>

          <p className="mt-5 max-w-xl text-body text-charcoal-600">
            Pharmix keeps stock, sales and accounts in one place. Ivory surfaces, one cobalt accent,
            and a ledger that rounds to the paisa — so a queue at 9 pm never turns into a
            reconciliation at midnight.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3">
            <Link href="/design" className={buttonClass("primary", "md")}>
              Open the design system
              <ArrowRightIcon className="size-[18px]" />
            </Link>
            <a href="#health" className={buttonClass("ghost", "md")}>
              Check API health
            </a>
          </div>

          <dl className="mt-12 grid max-w-2xl grid-cols-2 gap-x-8 gap-y-5 border-t border-line-soft pt-6 sm:grid-cols-3">
            <Meta label="Money" value="PKR · paisa BigInt" />
            <Meta label="Tenancy" value="shared DB + RLS" />
            <Meta label="Stack" value="Next.js · NestJS · Prisma" />
          </dl>
        </section>

        <Section
          id="status"
          eyebrow="Phase 1 · Done criteria"
          title="What already runs today"
          lead="Every item below boots with one command. Nothing here is a mock — the health card talks to the real API."
        >
          <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FOUNDATION_ITEMS.map((item) => (
              <li key={item.title} className="surface flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex size-10 items-center justify-center rounded-md bg-ivory-200 text-charcoal-700">
                    <item.Icon className="size-[19px]" />
                  </span>
                  <Badge tone={item.status === "ready" ? "success" : "neutral"}>
                    {item.status === "ready" ? "ready" : "configured"}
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
          id="health"
          eyebrow="Live check"
          title="The API answers, even before Postgres exists"
          lead="Phase 1 runs the design surface before every machine has a database. Health reports degraded instead of pretending everything is fine."
        >
          <div className="grid items-start gap-8 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="space-y-5">
              <p className="text-body text-charcoal-600">
                Start both apps from the repo root with <Code>pnpm dev</Code>. The web app calls
                <Code>GET /api/v1/health</Code> from the browser, so this card also proves CORS, the
                global prefix and the response envelope.
              </p>
              <ul className="space-y-3 text-small text-charcoal-700">
                <Bullet>
                  Money never leaves the API as a string or a float — the BigInt interceptor
                  converts it on the way out.
                </Bullet>
                <Bullet>
                  Every request carries an <Code>x-request-id</Code> header, and its log line is one
                  JSON object.
                </Bullet>
                <Bullet>
                  Errors keep one shape: status, code, message, request id, timestamp, path.
                </Bullet>
              </ul>
            </div>
            <ApiHealthCard />
          </div>
        </Section>
      </main>

      <footer className="mt-8 border-t border-line-soft bg-ivory-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-8 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark />
            <span className="text-small text-charcoal-600">
              Pharmix · Phase 1 foundation · built on the Soft UI ivory system
            </span>
          </div>
          <div className="flex items-center gap-5 text-small">
            <Link href="/design" className="font-medium text-charcoal-600 hover:text-charcoal-900">
              Design system
            </Link>
            <span className="text-charcoal-400">Sentry wiring pending DSN</span>
          </div>
        </div>
      </footer>
    </div>
  );
}

function BrandMark() {
  return (
    <span
      className="flex size-8 items-center justify-center rounded-[10px] bg-cobalt-glow shadow-cobalt"
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        className="size-4 text-white"
        fill="none"
        stroke="currentColor"
        strokeWidth={2.4}
        strokeLinecap="round"
      >
        <path d="M12 6v12M6 12h12" />
      </svg>
    </span>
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
