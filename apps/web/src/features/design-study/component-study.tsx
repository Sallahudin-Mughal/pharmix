import Link from "next/link";

import {
  Badge,
  BottomNav,
  Button,
  Checkbox,
  Notification,
  ProfileCard,
  Progress,
  SearchField,
  Section,
  Slider,
  Swatch,
  Switch,
  Tabs,
} from "@/components/ui";
import { ArrowRightIcon, BellIcon, CheckIcon, CompassIcon, SparkIcon } from "@/components/ui/icons";

const PALETTE = [
  {
    name: "Ivory",
    note: "paper surfaces",
    swatches: [
      { token: "ivory-50", hex: "#FDFCF6" },
      { token: "ivory-100", hex: "#FAF9F0" },
      { token: "ivory-200", hex: "#F5F4E9" },
      { token: "ivory-300", hex: "#EFEEDE" },
      { token: "ivory-400", hex: "#E6E4D2" },
      { token: "ivory-500", hex: "#D9D6C1" },
    ],
  },
  {
    name: "Charcoal",
    note: "ink",
    swatches: [
      { token: "charcoal-900", hex: "#1E252B" },
      { token: "charcoal-800", hex: "#2D3741" },
      { token: "charcoal-700", hex: "#3F4A54" },
      { token: "charcoal-600", hex: "#5A646D" },
      { token: "charcoal-500", hex: "#7A828A" },
      { token: "charcoal-400", hex: "#9AA1A7" },
    ],
  },
  {
    name: "Cobalt",
    note: "one accent",
    swatches: [
      { token: "cobalt-700", hex: "#063CAB" },
      { token: "cobalt-600", hex: "#084BD0" },
      { token: "cobalt-500", hex: "#0C5CEC" },
      { token: "cobalt-400", hex: "#5B92FB" },
      { token: "cobalt-100", hex: "#DCE8FF" },
      { token: "cobalt-50", hex: "#EEF4FF" },
    ],
  },
  {
    name: "Mist",
    note: "support",
    swatches: [
      { token: "mist-50", hex: "#F4F7FC" },
      { token: "mist-100", hex: "#E9EEF8" },
      { token: "mist-200", hex: "#D7E0F0" },
      { token: "mist-300", hex: "#BCCBE4" },
      { token: "mist-400", hex: "#9FB2D4" },
      { token: "line-strong", hex: "#D5D2C1" },
    ],
  },
  {
    name: "Semantic",
    note: "muted on purpose",
    swatches: [
      { token: "success-500", hex: "#1F8A63" },
      { token: "success-50", hex: "#E8F5EF" },
      { token: "warning-500", hex: "#B97A1E" },
      { token: "warning-50", hex: "#FBF2E2" },
      { token: "danger-500", hex: "#BF4A4A" },
      { token: "danger-50", hex: "#FBECEB" },
    ],
  },
];

const TYPEFACES = [
  { name: "Display", spec: "48 / 1.02 · 800 · −3.5%", className: "text-display font-extrabold" },
  { name: "H1", spec: "36 / 1.10 · 700 · −3%", className: "text-h1 font-bold" },
  { name: "H2", spec: "28 / 1.15 · 700 · −2%", className: "text-h2 font-bold" },
  { name: "H3", spec: "20 / 1.30 · 600", className: "text-h3 font-semibold" },
  { name: "Body", spec: "15 / 1.55 · 400", className: "text-body" },
  { name: "Small", spec: "13 / 1.50 · 500", className: "text-small font-medium" },
];

export function ComponentStudy() {
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-30 border-b border-line-soft/80 bg-ivory-100/85 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-6 px-6">
          <Link href="/" className="flex items-center gap-2.5">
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
            <span className="text-[17px] font-bold tracking-tight text-charcoal-900">Pharmix</span>
          </Link>

          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="text-small font-medium text-charcoal-600 hover:text-charcoal-900"
            >
              Foundation
            </Link>
            <Badge tone="cobalt">Soft UI · v1</Badge>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6">
        <section className="pb-12 pt-16 sm:pt-20">
          <p className="eyebrow">Soft system · UI component study</p>
          <h1 className="mt-4 max-w-3xl text-display font-extrabold text-charcoal-900">
            Calm interfaces for a brighter tomorrow.
          </h1>
          <p className="mt-5 max-w-xl text-body text-charcoal-600">
            Ivory paper, charcoal ink, one cobalt accent. Every value below comes from the same
            token file the app imports — what you see here is what ships in the pharmacy screens.
          </p>
        </section>

        <div className="rule" />

        <Section
          id="colour"
          eyebrow="01 · Colour"
          title="Five families, one accent"
          lead="Cobalt stays under a tenth of any screen. Ivory carries the page, charcoal carries the words."
        >
          <div className="space-y-8">
            {PALETTE.map((family) => (
              <div key={family.name}>
                <div className="mb-3 flex items-baseline gap-3">
                  <h3 className="text-[15px] font-semibold text-charcoal-900">{family.name}</h3>
                  <span className="text-[12px] uppercase tracking-wide text-charcoal-400">
                    {family.note}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-x-4 gap-y-4 sm:grid-cols-6">
                  {family.swatches.map((swatch) => (
                    <Swatch key={swatch.token} token={swatch.token} hex={swatch.hex} />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Section>

        <div className="rule" />

        <Section
          id="typography"
          eyebrow="02 · Typography"
          title="One family, six sizes"
          lead="Plus Jakarta Sans. Headlines tighten, body stays plain. Money is always tabular so columns line up."
        >
          <div className="surface overflow-hidden">
            {TYPEFACES.map((type) => (
              <div
                key={type.name}
                className="flex flex-col gap-2 border-b border-line-soft px-5 py-5 last:border-b-0 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8"
              >
                <div className="shrink-0 sm:w-40">
                  <p className="text-[13px] font-semibold text-charcoal-800">{type.name}</p>
                  <p className="tabular text-[12px] text-charcoal-400">{type.spec}</p>
                </div>
                <p className={`${type.className} min-w-0 text-charcoal-900`}>
                  The quick brown fox pays Rs 1,234.50
                </p>
              </div>
            ))}
            <div className="flex flex-col gap-2 bg-ivory-50 px-5 py-5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-8">
              <div className="shrink-0 sm:w-40">
                <p className="text-[13px] font-semibold text-charcoal-800">Micro</p>
                <p className="tabular text-[12px] text-charcoal-400">11 / 1.40 · 600 · +9%</p>
              </div>
              <p className="text-micro font-semibold uppercase text-charcoal-600">
                Inventory · batch · expiry
              </p>
            </div>
          </div>
        </Section>

        <div className="rule" />

        <Section
          id="controls"
          eyebrow="03 · Controls"
          title="Quiet by default, obvious on focus"
          lead="44 px targets, 14 px radii, a cobalt ring only when something is active or focused."
        >
          <div className="grid gap-5 lg:grid-cols-2">
            <Panel title="Search & buttons">
              <SearchField hint="⌘K" />
              <div className="flex flex-wrap items-center gap-2.5">
                <Button leadingIcon={<SparkIcon className="size-[18px]" />}>Primary</Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="mist">Mist</Button>
                <Button variant="ghost">Ghost</Button>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <Button size="sm">Small</Button>
                <Button size="sm" variant="mist">
                  Small mist
                </Button>
                <Button size="sm" variant="ghost" disabled>
                  Disabled
                </Button>
              </div>
            </Panel>

            <Panel title="Switches & checkboxes">
              <div className="space-y-4">
                <Switch
                  label="Expiry alerts"
                  description="Warn the counter 30 days before a batch expires."
                  defaultChecked
                />
                <Switch label="Low stock digest" description="One email every morning at 9 am." />
              </div>
              <div className="rule" />
              <div className="space-y-3.5">
                <Checkbox label="Print a receipt with every sale" defaultChecked />
                <Checkbox
                  label="Ask for a prescription on Schedule H"
                  description="Can be overridden by a pharmacist login."
                  defaultChecked
                />
                <Checkbox label="Round the bill to the nearest rupee" />
              </div>
            </Panel>

            <Panel title="Progress & slider">
              <Progress
                value={72}
                label="Monthly target"
                caption="Rs 1.8m of Rs 2.5m · 12 days left"
              />
              <div className="rule" />
              <div className="space-y-5">
                <Slider label="Discount ceiling" defaultValue={10} suffix="%" />
                <Slider label="Reorder level" defaultValue={40} suffix=" units" />
              </div>
            </Panel>

            <Panel title="Tabs">
              <Tabs items={["All", "Low stock", "Expiring", "Ordered"]} />
              <div className="grid gap-2.5 text-small">
                <Row label="Panadol 500 mg" meta="2,400 in stock" tone="ok" />
                <Row label="Augmentin 625 mg" meta="18 left · reorder" tone="warn" />
                <Row label="Insulin Mixtard" meta="expires in 21 days" tone="warn" />
              </div>
            </Panel>
          </div>
        </Section>

        <div className="rule" />

        <Section
          id="surfaces"
          eyebrow="04 · Surfaces"
          title="Cards that sit on paper, not in boxes"
          lead="One border, one shadow. No bordered card inside another bordered card — nesting is done with spacing."
        >
          <div className="grid gap-5 lg:grid-cols-3">
            <ProfileCard
              name="Alex Rivera"
              role="Product designer"
              bio="Thoughtful tools for a kinder counter. Keeps a tab on stock, not on people."
            />

            <div className="space-y-4">
              <Notification
                title="You're all set!"
                body="Your changes have been saved to the branch."
                icon={<CheckIcon className="size-4" />}
              />
              <Notification
                title="Two batches expired"
                body="Move them to quarantine before the next delivery."
                icon={<BellIcon className="size-4" />}
                action={<Badge tone="warning">review</Badge>}
              />
            </div>

            <div className="flex justify-center lg:justify-end">
              <PhonePreview />
            </div>
          </div>
        </Section>

        <div className="rule" />

        <Section
          id="rules"
          eyebrow="05 · Rules"
          title="What keeps it from drifting"
          lead="Short list, enforced in review."
        >
          <ul className="grid gap-4 sm:grid-cols-2">
            {[
              "Cobalt covers 5–8 % of a screen, never a full surface.",
              "Spacing is 4 px based; sections breathe at 80 / 48 / 32.",
              "Money uses tabular numerals; nothing is right-aligned by eye.",
              "Focus is a cobalt ring with 3 px offset — never a colour swap alone.",
              "Motion is 140–320 ms with one easing curve, and it stops for reduced motion.",
              "New values go into tokens.css first, then the Tailwind preset.",
            ].map((rule) => (
              <li
                key={rule}
                className="flex gap-3 rounded-lg border border-line-soft bg-white px-4 py-3.5"
              >
                <CompassIcon className="mt-0.5 size-[18px] shrink-0 text-cobalt-500" />
                <span className="text-small text-charcoal-700">{rule}</span>
              </li>
            ))}
          </ul>
        </Section>
      </main>

      <footer className="mt-8 border-t border-line-soft bg-ivory-50">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-small text-charcoal-600">
            Source of truth: DESIGN.md · tokens.css · tailwind-preset.cjs
          </span>
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-small font-semibold text-cobalt-600 hover:text-cobalt-700"
          >
            Back to foundation
            <ArrowRightIcon className="size-4" />
          </Link>
        </div>
      </footer>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="surface p-5">
      <h3 className="eyebrow mb-4">{title}</h3>
      <div className="space-y-4">{children}</div>
    </div>
  );
}

function Row({ label, meta, tone }: { label: string; meta: string; tone: "ok" | "warn" }) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-md border border-line-soft px-3.5 py-2.5">
      <div className="min-w-0">
        <p className="truncate font-medium text-charcoal-800">{label}</p>
        <p className="tabular text-[12px] text-charcoal-500">{meta}</p>
      </div>
      <Badge tone={tone === "ok" ? "success" : "warning"}>
        {tone === "ok" ? "in stock" : "attention"}
      </Badge>
    </div>
  );
}

function PhonePreview() {
  return (
    <div className="w-[272px] overflow-hidden rounded-[30px] border border-ivory-400 bg-white shadow-lg">
      <div className="px-5 pb-3 pt-6">
        <p className="eyebrow">Overview</p>
        <p className="mt-2 text-h3 font-bold text-charcoal-900">Today at the counter</p>
        <div className="mt-4 space-y-2.5">
          {[
            { label: "Sales", value: "Rs 84,250" },
            { label: "Bills", value: "126" },
            { label: "Low stock", value: "8 items" },
          ].map((stat) => (
            <div
              key={stat.label}
              className="flex items-center justify-between rounded-md bg-ivory-100 px-3.5 py-2.5"
            >
              <span className="text-small text-charcoal-600">{stat.label}</span>
              <span className="tabular text-small font-semibold text-charcoal-900">
                {stat.value}
              </span>
            </div>
          ))}
        </div>
        <Progress value={72} caption="Target 72 %" />
      </div>
      <BottomNav />
    </div>
  );
}
