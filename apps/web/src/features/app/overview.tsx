"use client";
import { LedgerIcon, ActivityIcon, ArchiveIcon, BellIcon } from "@/components/ui/icons";
import Link from "next/link";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import styles from "./overview.module.css";
import { useEffect, useState } from "react";
import { formatPKR, formatWholesaleBoxes } from "@pharmix/shared";
import { Button, buttonClass } from "@/components/ui/button";
import { messageOf, request } from "@/lib/api";
import { useSession } from "./session";

type Point = {
  period: string;
  netPaisa: number;
  profitPaisa: number;
  bills: number;
  returnedPaisa: number;
  taxPaisa: number;
};
type ChequeRow = {
  id: string;
  party: string;
  amountPaisa: number;
  chequeDate: string | null;
  encashDate: string | null;
  clearedAt: string | null;
};
type Overview = {
  today: string;
  trend: Point[];
  low: number;
  near: number;
  receivablePaisa: number;
  payablePaisa: number;
  notes: number;
  refundPaisa: number;
  top: { medicine: string; units: number; boxFactor?: number | null }[];
  payments: { method: string; amountPaisa: number }[];
  recent: { date: string; invoice: string; type: string; staff: string; amountPaisa: number }[];
  chequesOut: ChequeRow[];
  chequesIn: ChequeRow[];
};
const metricIcons = [LedgerIcon, ActivityIcon, ArchiveIcon, BellIcon];
const money = (n: number) => formatPKR(BigInt(n));
const shift = (date: string, days: number) =>
  new Date(Date.parse(date) + days * 86400000).toISOString().slice(0, 10);
const label = (day: string) =>
  new Date(day).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const report = (kind: string, date?: string) =>
  "/app/reports?kind=" + kind + (date ? "&date=" + date : "");

function chequeStatus(row: ChequeRow, today: string) {
  if (row.clearedAt) return { label: "Cleared", tone: "text-success-700 bg-success-50" };
  const due = row.encashDate?.slice(0, 10);
  if (!due) return { label: "Pending", tone: "text-charcoal-700 bg-ivory-100" };
  if (due < today) return { label: "Overdue", tone: "text-danger-600 bg-danger-50" };
  if (due === today) return { label: "Due today", tone: "text-warning-700 bg-warning-50" };
  return { label: "Pending", tone: "text-charcoal-700 bg-ivory-100" };
}

function ChequeList({
  title,
  hint,
  rows,
  today,
  href,
  empty,
}: {
  title: string;
  hint: string;
  rows: ChequeRow[];
  today: string;
  href: string;
  empty: string;
}) {
  return (
    <section className="surface min-w-0 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-bold">{title}</h2>
          <p className="text-xs text-charcoal-500">{hint}</p>
        </div>
        <Link href={href} className="shrink-0 text-sm font-semibold text-cobalt-700">
          View all →
        </Link>
      </div>
      {!rows.length ? (
        <p className="py-8 text-center text-sm text-charcoal-500">{empty}</p>
      ) : (
        <ul className="mt-4 divide-y divide-line-soft">
          {rows.map((row) => {
            const status = chequeStatus(row, today);
            return (
              <li
                key={row.id}
                className="flex flex-wrap items-start justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold text-charcoal-900" title={row.party}>
                    {row.party}
                  </p>
                  <p className="text-xs text-charcoal-500">
                    {(row.chequeDate || row.encashDate)?.slice(0, 10) ?? "No date"}
                    {row.encashDate ? ` · encash ${row.encashDate.slice(0, 10)}` : ""}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-semibold tabular-nums text-charcoal-900">
                    {money(row.amountPaisa)}
                  </p>
                  <span
                    className={`mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.tone}`}
                  >
                    {status.label}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function Trend({ data }: { data: Overview }) {
  const [span, setSpan] = useState(7);
  const [key, metric] = useState<"netPaisa" | "profitPaisa">("netPaisa");
  const [focus, select] = useState(data.today);
  const dates = Array.from({ length: span }, (_, i) => shift(data.today, i - span + 1));
  const values = dates.map((d) => data.trend.find((r) => r.period === d)?.[key] ?? 0);
  const high = Math.max(0, ...values),
    low = Math.min(0, ...values);
  const range = high - low || 1;
  const index = dates.includes(focus) ? dates.indexOf(focus) : span - 1;
  return (
    <section className="surface min-w-0 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-bold">Sales performance</h2>
        <div className="flex min-w-0 flex-wrap gap-2 text-xs">
          <select
            className="pl-3"
            aria-label="Chart metric"
            value={key}
            onChange={(e) => metric(e.target.value === "netPaisa" ? "netPaisa" : "profitPaisa")}
          >
            <option value="netPaisa">Net sales</option>
            <option value="profitPaisa">Gross profit</option>
          </select>
          <select
            className="pl-3"
            aria-label="Chart period"
            value={span}
            onChange={(e) => setSpan(Number(e.target.value))}
          >
            <option value={7}>7 days</option>
            <option value={30}>30 days</option>
          </select>
        </div>
      </div>
      <p className="mt-4 text-sm text-charcoal-600">
        {label(dates[index])} ·{" "}
        <strong className="tabular-nums text-charcoal-900">{money(values[index])}</strong>
      </p>
      <div className="relative mt-5 flex h-36 border-y border-dashed border-line-soft">
        <div
          className="pointer-events-none absolute inset-x-0 border-t border-line-soft"
          style={{ bottom: (-low / range) * 100 + "%" }}
        />
        {dates.map((d, i) => (
          <button
            key={d}
            type="button"
            aria-pressed={index === i}
            aria-label={label(d) + " " + money(values[i])}
            onFocus={() => select(d)}
            onMouseEnter={() => select(d)}
            onClick={() => select(d)}
            className="relative flex flex-1 justify-center rounded-md hover:bg-cobalt-50"
          >
            <span
              className={`absolute w-[65%] max-w-10 rounded-md ${styles.bar}`}
              style={{
                transformOrigin: values[i] < 0 ? "top" : "bottom",
                animationDelay: 220 + i * (span === 7 ? 45 : 10) + "ms",
                height: (Math.abs(values[i]) / range) * 100 + "%",
                minHeight: values[i] ? "3px" : "1px",
                bottom: ((values[i] < 0 ? values[i] - low : -low) / range) * 100 + "%",
                background: values[i] < 0 ? "#f04b69" : index === i ? "#5065f6" : "#b7c0ff",
              }}
            />
          </button>
        ))}
        {!high && !low && (
          <p className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-charcoal-500">
            No activity in this period
          </p>
        )}
      </div>
      <div className="mt-2 flex justify-between text-[10px] text-charcoal-500 sm:text-xs">
        {dates.map((d, i) => (span === 7 || i % 7 === 0 ? <span key={d}>{label(d)}</span> : null))}
      </div>
    </section>
  );
}

export function OverviewPanel({
  branch,
  hideTitle = false,
}: {
  branch: string;
  hideTitle?: boolean;
}) {
  const { activeBranch, tenant } = useSession();
  const wholesale = tenant?.businessType === "WHOLESALE";
  const soldPacks = (row: Overview["top"][number]) =>
    wholesale ? (row.boxFactor ? row.units / row.boxFactor : 0) : row.units;
  const [data, set] = useState<Overview>();
  const [error, fail] = useState("");
  const [version, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    const load = () => {
      if (document.hidden) return;
      request<Overview>("/reports/" + branch + "?kind=overview")
        .then((r) => {
          if (live) {
            set(r);
            fail("");
          }
        })
        .catch((e) => {
          if (live) fail(messageOf(e, "Dashboard unavailable"));
        });
    };
    load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      live = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [branch, version]);
  const now = data?.trend.find((r) => r.period === data.today);
  const yesterday = data?.trend.find((r) => r.period === shift(data.today, -1));
  const difference = (n: number) => (n > 0 ? "+" : "") + money(n) + " vs yesterday";
  return (
    <div className={`space-y-5 ${styles.dashboard}`}>
      <header className="flex flex-wrap items-center justify-end gap-3">
        {!hideTitle && (
          <div className="mr-auto">
            <h1 className="text-h1 font-extrabold">Dashboard</h1>
            <p className="text-small text-charcoal-600">
              {tenant?.name} · {activeBranch?.name} {data && "· " + data.today}
            </p>
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="mist" size="sm" onClick={() => refresh((v) => v + 1)}>
            Refresh
          </Button>
          <Link className={buttonClass("primary", "sm")} href="/app/reports">
            View reports →
          </Link>
        </div>
      </header>
      {error && (
        <p role="alert" className="text-danger-500">
          {error}
        </p>
      )}
      {!data && !error && <LoadingSkeleton label="Loading branch totals" variant="dashboard" />}
      {data && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              [
                "Net sales today",
                money(now?.netPaisa ?? 0),
                difference((now?.netPaisa ?? 0) - (yesterday?.netPaisa ?? 0)),
                "daily",
                "#5065f6",
              ],
              [
                "Gross profit today",
                money(now?.profitPaisa ?? 0),
                difference((now?.profitPaisa ?? 0) - (yesterday?.profitPaisa ?? 0)),
                "profit",
                "#28b95e",
              ],
              ["Low stock", String(data.low), "At or below reorder level", "low", "#ffdb45"],
              ["Near expiry", String(data.near), "Batches within 30 days", "expiry", "#f04b69"],
            ].map(([title, value, hint, kind, color], i) => {
              const Icon = metricIcons[i];
              return (
                <Link
                  key={title}
                  href={report(kind, data.today)}
                  className={`surface min-w-0 p-4 hover:border-cobalt-500 ${styles.card}`}
                  style={{ animationDelay: i * 65 + "ms" }}
                >
                  <p className="flex items-center gap-2 text-sm font-semibold text-charcoal-600">
                    <span
                      className="grid size-9 shrink-0 place-items-center rounded-md"
                      style={{
                        background: color + "21",
                        color: ["#4053dc", "#127744", "#886009", "#be3150"][i],
                      }}
                    >
                      <Icon className="size-5" />
                    </span>
                    {title}
                  </p>
                  <p className="mb-2 mt-4 overflow-hidden break-words text-2xl tracking-tight font-extrabold tabular-nums">
                    <span key={value} className={styles.value}>
                      {value}
                    </span>
                  </p>
                  <p className="text-xs text-charcoal-600">{hint}</p>
                </Link>
              );
            })}
          </div>
          <div className="grid gap-4 xl:grid-cols-[1.65fr_1fr]">
            <Trend key={data.today} data={data} />
            <section className="surface p-5">
              <h2 className="font-bold">Top medicines today</h2>
              <p className="text-xs text-charcoal-500">
                {wholesale ? "Boxes sold after returns" : "Units sold after returns"}
              </p>
              {!data.top.length && (
                <p className="py-12 text-center text-sm text-charcoal-500">
                  Medicines will appear here after a sale.
                </p>
              )}
              {data.top.map((r, i) => (
                <div key={i} className="mt-3 text-sm">
                  <div className="flex justify-between gap-2">
                    <span className="truncate" title={r.medicine}>
                      {r.medicine}
                    </span>
                    <strong>
                      {wholesale
                        ? formatWholesaleBoxes(r.units, r.boxFactor ?? undefined)
                        : r.units}
                    </strong>
                  </div>
                  <div className="mt-1 h-1 rounded-full bg-cobalt-50">
                    <div
                      className={`h-full rounded-full bg-[#5065f6] ${styles.fill}`}
                      style={{ width: (soldPacks(r) / (soldPacks(data.top[0]) || 1)) * 100 + "%" }}
                    />
                  </div>
                </div>
              ))}
            </section>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            <section className="surface space-y-3 p-4 text-sm">
              <h2 className="font-bold">Payments today</h2>
              {["CASH", "CARD", "WALLET"].map((m, i) => (
                <p className="flex flex-wrap justify-between gap-2" key={m}>
                  {["Cash", "Card", "Wallet"][i]}
                  <strong>
                    {money(data.payments.find((p) => p.method === m)?.amountPaisa ?? 0)}
                  </strong>
                </p>
              ))}
              <p className="text-xs text-charcoal-500">Includes collections, less refunds</p>
            </section>
            <section className="surface space-y-3 p-4 text-sm">
              <h2 className="font-bold">Outstanding balances</h2>
              <p>Supplier payable</p>
              <strong className="block">{money(data.payablePaisa)}</strong>
              <p>Customer receivable</p>
              <strong className="block">{money(data.receivablePaisa)}</strong>
            </section>
            <section className="surface space-y-3 p-4 text-sm">
              <h2 className="font-bold">Today’s counter</h2>
              {[
                ["Bills", now?.bills ?? 0],
                ["Tax", money(now?.taxPaisa ?? 0)],
                ["Returns (" + data.notes + ")", money(now?.returnedPaisa ?? 0)],
                ["Refunds", money(data.refundPaisa)],
              ].map(([k, v]) => (
                <p key={k} className="flex flex-wrap justify-between gap-2">
                  {k}
                  <strong>{v}</strong>
                </p>
              ))}
              <Link
                className="block font-semibold text-cobalt-700"
                href={report("returns", data.today)}
              >
                View returns →
              </Link>
            </section>
          </div>
          <div className="grid gap-4 xl:grid-cols-2">
            <ChequeList
              title="Cheques given"
              hint="Cheques you gave to suppliers / wholesalers"
              rows={data.chequesOut ?? []}
              today={data.today}
              href="/app/purchasing"
              empty="No supplier cheques recorded."
            />
            <ChequeList
              title="Cheques received"
              hint="Cheques customers gave to you"
              rows={data.chequesIn ?? []}
              today={data.today}
              href="/app/customers"
              empty="No customer cheques recorded."
            />
          </div>

          <section className="surface overflow-hidden">
            <div className="flex items-center justify-between gap-2 p-5">
              <h2 className="font-bold">Recent transactions</h2>
              <Link href={report("transactions")} className="text-sm font-semibold text-cobalt-700">
                View all →
              </Link>
            </div>
            <div className="overflow-auto">
              <table className="w-full whitespace-nowrap text-left text-sm">
                <thead className="bg-cobalt-50 text-cobalt-700">
                  <tr>
                    {["Date & time", "Document", "Type", "Cashier", "Amount"].map((k) => (
                      <th key={k} className="px-4 py-3 last:text-right">
                        {k}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.recent.map((r, i) => (
                    <tr key={i} className="border-t border-line-soft">
                      {[r.date, r.invoice, r.type, r.staff, money(r.amountPaisa)].map((v, j) => (
                        <td key={j} className="px-4 py-3 last:text-right last:font-semibold">
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!data.recent.length && (
              <p className="p-6 text-center text-sm text-charcoal-500">
                No transactions in the last 30 days.
              </p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
