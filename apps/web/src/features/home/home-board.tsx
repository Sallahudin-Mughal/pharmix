"use client";
import Link from "next/link";
import Script from "next/script";
import { useState } from "react";
import { BrandLink, BrandMark } from "@/components/brand";
import { buttonClass } from "@/components/ui/button";
import { ArrowRightIcon, ArchiveIcon, ActivityIcon, LedgerIcon } from "@/components/ui/icons";
import { ApiHealthCard } from "@/features/foundation/api-health-card";
import "./home.css";

const basket = [
  {
    name: "Cotton rolls",
    unit: "100 g",
    price: 145,
    Icon: ArchiveIcon,
    tone: "bg-cobalt-50 text-cobalt-700",
  },
  {
    name: "Gauze bandage",
    unit: "5 cm",
    price: 85,
    Icon: ActivityIcon,
    tone: "bg-success-50 text-success-500",
  },
  {
    name: "Paper tape",
    unit: "1 roll",
    price: 120,
    Icon: LedgerIcon,
    tone: "bg-warning-50 text-warning-500",
  },
];
function SalePreview() {
  const [counts, update] = useState([1, 2, 1]);
  const total = basket.reduce((sum, row, i) => sum + counts[i] * row.price, 0);
  return (
    <div className="showcase hero__art span-6 start-7" data-enter-media="">
      <div className="app-frame" aria-label="Interactive checkout preview">
        <div className="flex items-center gap-3 border-b border-line-soft pb-4">
          <BrandMark />
          <strong>Point of sale</strong>
          <span className="ml-auto rounded-full bg-cobalt-50 px-3 py-1 text-xs font-semibold text-cobalt-700">
            Preview
          </span>
        </div>
        <div className="flex items-center justify-between pt-5 text-sm">
          <strong>Current sale</strong>
          <span className="text-charcoal-600">Walk-in customer</span>
        </div>
        {basket.map(({ name, unit, price, Icon, tone }, i) => (
          <div className="sale-line" key={name}>
            <span className={"grid size-10 place-items-center rounded-lg " + tone}>
              <Icon className="size-5" />
            </span>
            <div>
              <strong>{name}</strong>
              <p className="mt-1 text-xs text-charcoal-600">
                {unit} · Rs {price}
              </p>
            </div>
            <div className="stepper" role="group" aria-label={name + " quantity"}>
              {[-1, 1].map((d) => (
                <button
                  key={d}
                  type="button"
                  aria-label={(d > 0 ? "Add " : "Remove ") + name}
                  disabled={d < 0 ? !counts[i] : counts[i] >= 9}
                  onClick={() => update((old) => old.map((n, k) => (k === i ? n + d : n)))}
                >
                  {d > 0 ? "+" : "−"}
                </button>
              ))}
              <span>{counts[i]}</span>
            </div>
            <strong className="text-right">Rs {price * counts[i]}</strong>
          </div>
        ))}
        <div className="mt-5 flex items-center justify-between rounded-lg bg-cobalt-600 px-5 py-4 text-white">
          <strong>Net total</strong>
          <output className="text-xl font-bold">Rs {total.toLocaleString("en-PK")}</output>
        </div>
      </div>
    </div>
  );
}
export function HomeBoard() {
  return (
    <>
      <link rel="stylesheet" href="/assets/motion/motion.css" precedence="default" />
      <header className="nav landing">
        {" "}
        <div className="wrap nav__bar">
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          <BrandLink />
          <nav aria-label="Main">
            <a href="#health" className="hidden font-semibold text-charcoal-600 sm:inline">
              Service status
            </a>
            <Link href="/login" className={buttonClass("mist")}>
              Sign in
            </Link>
          </nav>
        </div>
      </header>
      <main className="landing" id="main">
        <section className="hero hero--collage" data-enter="">
          <div className="wrap">
            <div className="hero-text hero__grid">
              <div className="intro hero__text span-5">
                <h1>Pharmacy software for Pakistan.</h1>
                <p>
                  Ring up sales and see which batches expire in the next 30 days. Switch branches
                  without signing out.
                </p>
                <div className="btn-row flex flex-wrap gap-3">
                  <Link href="/signup" className={buttonClass("primary", "lg", "btn btn--primary")}>
                    Create pharmacy <ArrowRightIcon className="size-4" />
                  </Link>
                  <Link href="/app" className={buttonClass("mist", "lg", "btn btn--secondary")}>
                    Open dashboard
                  </Link>
                </div>
              </div>
              <SalePreview />
            </div>
          </div>
        </section>
        <section id="health" className="section ground-inverse" data-moment="iris-opens">
          <div className="wrap">
            <div className="section-head">
              <h2>Pharmix service status</h2>
              <p>Check the connection to Pharmix and the database before you open the counter.</p>
              <Link href="/login" className={buttonClass("mist", "lg", "btn btn--secondary")}>
                Sign in to Pharmix
              </Link>
            </div>
            <div className="health-card app-frame">
              <ApiHealthCard />
            </div>
          </div>
        </section>
      </main>

      <Script type="module" src="/assets/motion/motion.js" />
      <Script type="module" src="/assets/moments/moments.js" />
    </>
  );
}
