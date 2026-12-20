"use client";
import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { fromPaisa, formatPKR, formatWholesaleBoxes } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { SkeletonRows } from "@/components/ui/skeleton";
import { messageOf, request } from "@/lib/api";
import { useSession } from "./session";
import { selectStyle } from "../catalog/data";

const sales = "period bills grossPaisa returnedPaisa netPaisa taxPaisa roundingPaisa";
const lots = "medicine batch expiry units unit packSize packCostPaisa valuePaisa";
const definitions = {
  daily: ["Daily sales", sales],
  monthly: ["Monthly sales", sales],
  profit: ["Gross profit", "period revenuePaisa costPaisa profitPaisa"],
  tax: ["Tax summary", "period chargedPaisa reversedPaisa taxPaisa"],
  transactions: ["Transactions", "date invoice type staff amountPaisa"],
  returns: ["Sales returns", "date note invoice medicine units returnedPaisa refundPaisa method"],
  purchases: ["Purchases", "date receipt supplier staff receivedPaisa returnedPaisa netPaisa"],
  stock: ["Stock valuation", lots],
  low: ["Low stock", "medicine unit available threshold"],
  expiry: ["Expiry", "medicine batch expiry days units unit valuePaisa"],
  dead: ["Dead stock", lots],
};
type Kind = keyof typeof definitions;
type Row = Record<string, string | number | null>;
type Result = { rows: Row[]; users: { id: string; name: string }[] };
const labels: Record<string, string> = {
  period: "Period",
  bills: "Bills",
  grossPaisa: "Billed",
  returnedPaisa: "Returns",
  netPaisa: "Net",
  taxPaisa: "Net tax",
  roundingPaisa: "Round-off",
  revenuePaisa: "Excl. tax",
  costPaisa: "Cost of sales",
  profitPaisa: "Gross profit",
  chargedPaisa: "Tax charged",
  reversedPaisa: "Tax reversed",
  date: "Date",
  invoice: "Document",
  type: "Type",
  staff: "Staff",
  amountPaisa: "Amount",
  note: "Credit note",
  medicine: "Medicine",
  units: "Units",
  refundPaisa: "Refunded",
  method: "Method",
  receipt: "GRN",
  supplier: "Supplier",
  receivedPaisa: "Received",
  batch: "Batch",
  expiry: "Expiry",
  unit: "Unit",
  packSize: "Packs per carton",
  packCostPaisa: "Cost per carton",
  valuePaisa: "Stock value",
  days: "Days left",
  available: "Available",
  threshold: "Reorder level",
};
const cash = (k: string) => k.endsWith("Paisa");
const display = (k: string, value: Row[string]) =>
  cash(k) && typeof value === "number" ? formatPKR(BigInt(value)) : (value ?? "—");
const dateKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const tips: Partial<Record<Kind, string>> = {
  profit:
    "After discounts and returns, excluding tax and bill rounding. Cost comes from each original sale line.",
  purchases: "Receipts and purchase returns by posting date.",
  stock: "Current positive stock, including expired batches, valued at each batch’s pack cost.",
  expiry:
    "Expired stock and batches expiring within the selected number of days. Zero means today.",
  low: "Available unexpired, reconciled stock at or below the reorder level.",
  dead: "Batches held for the selected time with no sale from that batch during the period.",
  tax: "Tax charged less tax reversed on the credit note date.",
  returns: "Returns include credits against unpaid balances. Refunded shows money paid back.",
};
export function Reports() {
  const params = useSearchParams();
  const { branches, activeBranch, tenant, setBranch } = useSession();
  const requested = params.get("kind") ?? "daily";
  const [kind, change] = useState<Kind>(
    Object.hasOwn(definitions, requested) ? (requested as Kind) : "daily",
  );
  const now = Date.now() + 5 * 3600000;
  const [from, setFrom] = useState(params.get("date") ?? dateKey(now - 29 * 86400000));
  const [to, setTo] = useState(params.get("date") ?? dateKey(now));
  const [filter, setFilter] = useState({ id: "", branch: "" });
  const user = filter.branch === activeBranch?.id ? filter.id : "";
  const setUser = (id: string) => setFilter({ id, branch: activeBranch?.id ?? "" });
  const [days, setDays] = useState(kind === "expiry" ? "30" : "90");
  const [page, setPage] = useState(0);
  const [limit, setLimit] = useState(10);
  const [version, reload] = useState(0);
  const [result, set] = useState<Result>();
  const [error, fail] = useState("");
  const [exporting, lock] = useState(false);
  const [downloadError, notify] = useState("");

  const inventory = ["stock", "expiry", "dead", "low"].includes(kind);
  const windowed = kind === "expiry" || kind === "dead";
  const [title, fields] = definitions[kind];
  const keys = fields.split(" ");
  const branch = activeBranch?.id;
  const invalid = inventory
    ? windowed && (!Number.isInteger(+days) || +days < 1 || +days > 3650)
      ? "Enter 1–3650 days."
      : ""
    : !from || !to || from > to
      ? "Choose a valid date range."
      : "";
  useEffect(() => {
    set(undefined);
    setPage(0);
    fail("");
    notify("");
    if (!branch || invalid) return;
    let live = true;
    const query = new URLSearchParams({ kind });
    if (windowed) query.set("days", days);
    if (!inventory) {
      query.set("from", from);
      query.set("to", to);
      if (user) query.set("user", user);
    }
    const timer = setTimeout(
      () =>
        request<Result>("/reports/" + branch + "?" + query, { timeoutMs: 30000 })
          .then((data) => {
            if (live) set(data);
          })
          .catch((e) => {
            if (live) fail(messageOf(e, "Report unavailable"));
          }),
      150,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kind, days, from, to, user, branch, version, invalid, inventory, windowed]);
  const rows = result?.rows ?? [];
  const wholesale = tenant?.businessType === "WHOLESALE";
  function cell(row: Row, key: string) {
    if (!wholesale) return row[key];
    if (key === "unit") return "Box";
    if (["units", "available", "threshold"].includes(key) && typeof row[key] === "number") {
      return formatWholesaleBoxes(Number(row[key]), Number(row.boxFactor) || undefined);
    }
    if (key === "packSize" && typeof row.packSize === "number") {
      const factor = Number(row.boxFactor);
      return factor && row.packSize % factor === 0 ? row.packSize / factor : "Legacy pack";
    }
    return row[key];
  }
  const header = (key: string) =>
    wholesale && key === "packSize" ? "Boxes per purchase pack" : labels[key];
  const pages = Math.ceil(rows.length / limit);
  const staff = result?.users.find((u) => u.id === user)?.name;
  const summary = [
    tenant?.name,
    activeBranch?.name,
    inventory ? "Current stock " + dateKey(now) : from + " to " + to,
    windowed ? days + " days" : "",
    inventory ? "" : (staff ?? "All staff"),
    "PKR",
  ]
    .filter(Boolean)
    .join(" Â· ");
  const totals = keys.map((k, i) =>
    !i
      ? "Total"
      : (cash(k) && k !== "packCostPaisa") || k === "bills"
        ? rows.reduce((v, r) => v + Number(r[k]), 0)
        : null,
  );
  async function download(type: "xlsx" | "pdf") {
    lock(true);
    notify("");
    try {
      const table = rows.map((r) => keys.map((k) => cell(r, k)));
      if (totals.some((n) => typeof n === "number")) table.push(totals);
      const data = table.map((row) =>
        row.map((v, i) =>
          typeof v === "number" && cash(keys[i]) ? Number(fromPaisa(BigInt(v))) : (v ?? ""),
        ),
      );
      const { saveReport } = await import("./report-export");
      await saveReport(type, title, summary, keys.map(header), data, keys.map(cash));
    } catch (e) {
      notify(messageOf(e, "Export failed"));
    } finally {
      lock(false);
    }
  }
  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1 font-extrabold">Reports</h1>
          <p className="text-sm text-charcoal-600">Pakistan business dates Â· Amounts in PKR</p>
        </div>
        <Button size="sm" variant="mist" onClick={() => reload((v) => v + 1)}>
          Refresh
        </Button>
      </header>
      <section className="surface grid items-end gap-3 p-4 text-sm font-semibold sm:grid-cols-2 xl:grid-cols-5">
        <label>
          Report
          <select
            className={selectStyle}
            value={kind}
            onChange={(e) => {
              change(e.target.value as Kind);
              setDays(e.target.value === "expiry" ? "30" : "90");
              setUser("");
            }}
          >
            {Object.entries(definitions).map(([id, [label]]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Working branch
          <select
            className={selectStyle}
            value={branch ?? ""}
            onChange={(e) => {
              setBranch(e.target.value);
              setUser("");
            }}
          >
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
        </label>
        {!inventory && (
          <>
            <Field
              type="date"
              label="From"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
            <Field type="date" label="To" value={to} onChange={(e) => setTo(e.target.value)} />
            <label>
              Staff
              <select
                className={selectStyle}
                value={user}
                onChange={(e) => setUser(e.target.value)}
              >
                <option value="">All staff</option>
                {result?.users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
        {windowed && (
          <Field
            type="number"
            min={1}
            max={3650}
            label={kind === "expiry" ? "Expiry within days" : "Days without sales"}
            value={days}
            onChange={(e) => setDays(e.target.value)}
          />
        )}
      </section>
      <section className="surface min-w-0 overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div className="max-w-lg">
            <h2 className="text-lg font-bold">{title}</h2>
            <p className="mt-1 text-xs text-charcoal-600">
              {tips[kind] ?? "Sales less credit notes posted during the selected period."}
            </p>
          </div>
          <div className="flex gap-2">
            {(["xlsx", "pdf"] as const).map((t) => (
              <Button
                key={t}
                size="sm"
                variant="mist"
                disabled={!rows.length || exporting}
                onClick={() => void download(t)}
              >
                {t === "xlsx" ? "Excel" : "PDF"}
              </Button>
            ))}
          </div>
        </header>
        {downloadError && (
          <p className="px-5 text-danger-500" role="alert">
            {downloadError}
          </p>
        )}
        <div className="max-h-[55dvh] overflow-auto" key={page + "-" + limit}>
          <table className="w-full whitespace-nowrap text-left text-[13px] tabular-nums">
            <thead className="sticky top-0 bg-[#eff1ff] text-[#303b78]">
              <tr>
                {keys.map((k) => (
                  <th scope="col" className={"px-4 py-3 " + (cash(k) ? "text-right" : "")} key={k}>
                    {header(k)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {branch && !result && !invalid && !error && (
                <SkeletonRows columns={keys.length} label="Loading report" />
              )}
              {rows.slice(page * limit, (page + 1) * limit).map((r, i) => (
                <tr className="border-b border-line-soft hover:bg-cobalt-50" key={i}>
                  {keys.map((k) => (
                    <td
                      key={k}
                      className={
                        "px-4 py-3 " +
                        (cash(k) ? "text-right font-semibold " : "") +
                        (typeof r[k] === "number" && Number(r[k]) < 0 ? "text-danger-500" : "")
                      }
                    >
                      {display(k, cell(r, k))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
            {rows.length > 0 && totals.some((n) => typeof n === "number") && (
              <tfoot className="sticky bottom-0 bg-ivory-100 font-bold">
                <tr>
                  {totals.map((v, i) => (
                    <td key={i} className={"px-4 py-3 " + (cash(keys[i]) ? "text-right" : "")}>
                      {v !== null && display(keys[i], v)}
                    </td>
                  ))}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
        {!rows.length && (!branch || result || invalid || error) && (
          <p role="status" className="p-10 text-center text-sm text-charcoal-600">
            {!branch ? "Select a branch" : invalid || error || "No matching records."}
          </p>
        )}
        <footer className="flex flex-wrap items-center gap-3 p-4 text-xs">
          <label>
            Show{" "}
            <select
              className="pl-3"
              value={limit}
              onChange={(e) => {
                setLimit(+e.target.value);
                setPage(0);
              }}
            >
              {[10, 25, 50, 100].map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>{" "}
            entries
          </label>
          {rows.length} records
          {pages > 1 && (
            <nav aria-label="Report pages" className="ml-auto flex items-center gap-2">
              <Button variant="mist" size="sm" disabled={!page} onClick={() => setPage(page - 1)}>
                ‹
              </Button>
              <select
                aria-label="Page"
                className="pl-2"
                value={page}
                onChange={(e) => setPage(+e.target.value)}
              >
                {Array.from({ length: pages }, (_, i) => (
                  <option key={i} value={i}>
                    {i + 1} / {pages}
                  </option>
                ))}
              </select>
              <Button
                variant="mist"
                size="sm"
                disabled={page + 1 >= pages}
                onClick={() => setPage(page + 1)}
              >
                ›
              </Button>
            </nav>
          )}
        </footer>
      </section>
    </div>
  );
}
