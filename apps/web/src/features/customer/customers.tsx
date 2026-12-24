"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatPKR } from "@pharmix/shared";

import { Alert } from "@/components/ui/alert";
import { LoadingSkeleton, SkeletonRows } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { EyeIcon, LockIcon, PencilIcon, UnlockIcon } from "@/components/ui/icons";
import { SearchField } from "@/components/ui/search-field";
import { messageOf } from "@/lib/api";
import { success } from "@/lib/notifications";
import { selectStyle } from "../catalog/data";
import { useSession } from "../app/session";
import { customerApi } from "./api";
import { CustomerForm } from "./customer-form";
import { ImportCustomers } from "./import-panel";
import { Panel } from "./panel";
import { statementPdf } from "./statement";
import styles from "./customers.module.css";
import {
  dateTime,
  day,
  FILER_LABEL,
  TYPE_LABEL,
  type AgingReport,
  type Customer,
  type CustomerDetail,
  type CustomerFilter,
  type CustomerList,
  type CustomerRow,
  type CustomerType,
  type Reminders,
  type SaveValues,
} from "./types";

const money = (value: number) => formatPKR(BigInt(value));
const filters: { value: CustomerFilter; label: string }[] = [
  { value: "all", label: "All customers" },
  { value: "blocked", label: "Blocked" },
  { value: "over_limit", label: "Over credit limit" },
  { value: "overdue", label: "Overdue" },
  { value: "license_expiring", label: "Licence expiring" },
  { value: "license_expired", label: "Licence expired" },
];
const tabs = ["Customers", "Aging", "Licence reminders"] as const;
type Tab = (typeof tabs)[number];

export function Customers() {
  const { activeBranch } = useSession();
  return activeBranch ? (
    <Workspace key={activeBranch.id} branchId={activeBranch.id} />
  ) : (
    <p>Select an active branch to manage customers.</p>
  );
}

function Workspace({ branchId }: { branchId: string }) {
  const { activeBranch, tenant, can } = useSession();
  const manage = can("customer.manage");
  const [data, setData] = useState<CustomerList>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [actionError, setActionError] = useState("");
  const [revision, setRevision] = useState(0);
  const [query, setQuery] = useState("");
  const [term, setTerm] = useState("");
  const [type, setType] = useState<CustomerType | "">("");
  const [filter, setFilter] = useState<CustomerFilter>("all");
  const [tab, setTab] = useState<Tab>("Customers");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [backwards, setBackwards] = useState(false);
  const slide = backwards ? styles.back : styles.next;
  const [editing, setEditing] = useState<Customer | null | undefined>();
  const [formBusy, setFormBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [importing, setImporting] = useState(false);
  const [openId, setOpenId] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => {
      if (term !== query) {
        setPage(1);
        setTerm(query);
      }
    }, 250);
    return () => clearTimeout(timer);
  }, [query, term]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    customerApi
      .list(branchId, { q: term, type: type || undefined, filter, page, pageSize })
      .then((result) => {
        if (!live) return;
        setData(result);
        setPage(result.page);
        setError("");
      })
      .catch((caught) => {
        if (live) setError(messageOf(caught, "Could not load customers"));
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [branchId, term, type, filter, revision, page, pageSize]);

  const refresh = () => setRevision((value) => value + 1);

  async function save(values: SaveValues) {
    setFormBusy(true);
    setFormError("");
    try {
      await customerApi.save(branchId, values, editing?.id);
      success(editing ? "Customer updated" : "Customer added");
      setEditing(undefined);
      refresh();
    } catch (caught) {
      setFormError(messageOf(caught, "Could not save customer"));
    } finally {
      setFormBusy(false);
    }
  }

  async function toggleBlock(customer: Customer, block: boolean) {
    setActionError("");
    try {
      if (block) await customerApi.block(branchId, customer.id);
      else await customerApi.unblock(branchId, customer.id);
      success(block ? "Customer blocked" : "Customer unblocked");
      refresh();
    } catch (caught) {
      setActionError(messageOf(caught, "Could not update the account"));
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-h1 font-extrabold">Customers</h1>
          <p className="text-small text-charcoal-600">
            {activeBranch?.name} · {activeBranch?.code} · Ledger, credit control and licences
          </p>
        </div>
        {manage && (
          <div className="flex flex-wrap gap-2">
            <Button variant="mist" onClick={() => setImporting(true)}>
              Import CSV
            </Button>
            <Button
              onClick={() => {
                setFormError("");
                setEditing(null);
              }}
            >
              Add customer
            </Button>
          </div>
        )}
      </header>

      {error && <Alert tone="danger">{error}</Alert>}
      {actionError && <Alert tone="danger">{actionError}</Alert>}

      {data && <SummaryCards summary={data.summary} />}

      <nav className={styles.tabs} aria-label="Customers">
        {tabs.map((name) => (
          <Button
            key={name}
            size="sm"
            aria-pressed={name === tab}
            variant={name === tab ? "primary" : "ghost"}
            onClick={() => {
              setBackwards(tabs.indexOf(name) < tabs.indexOf(tab));
              setTab(name);
            }}
          >
            {name}
          </Button>
        ))}
      </nav>

      <section key={tab} className={`surface min-w-0 space-y-5 p-4 sm:p-6 ${slide}`}>
        {tab === "Customers" &&
          (data ? (
            <>
              <div className="flex flex-wrap items-center gap-3">
                <SearchField
                  className="min-w-56 flex-1"
                  aria-label="Search customers"
                  placeholder="Name, phone, NTN, STRN or licence"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                />
                <select
                  aria-label="Customer type"
                  className={selectStyle}
                  style={{ width: "auto" }}
                  value={type}
                  onChange={(event) => {
                    setPage(1);
                    setType(event.target.value as CustomerType | "");
                  }}
                >
                  <option value="">All types</option>
                  {(data.types.length
                    ? data.types
                    : Object.entries(TYPE_LABEL).map(([code, label]) => ({ code, label }))
                  ).map((entry) => (
                    <option key={entry.code} value={entry.code}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <select
                  aria-label="Customer filter"
                  className={selectStyle}
                  style={{ width: "auto" }}
                  value={filter}
                  onChange={(event) => {
                    setPage(1);
                    setFilter(event.target.value as CustomerFilter);
                  }}
                >
                  {filters.map((entry) => (
                    <option key={entry.value} value={entry.value}>
                      {entry.label}
                    </option>
                  ))}
                </select>
                <p className="text-small text-charcoal-600" role={loading ? undefined : "status"}>
                  {loading
                    ? "Updating…"
                    : data.total + (data.total === 1 ? " customer" : " customers")}
                </p>
              </div>

              <Directory
                motion={slide}
                page={data.page}
                loading={loading}
                rows={data.customers}
                manage={manage}
                onOpen={setOpenId}
                onEdit={(customer) => {
                  setFormError("");
                  setEditing(customer);
                }}
                onBlock={toggleBlock}
              />
              <Pager
                data={data}
                busy={loading}
                onPage={(target) => {
                  setBackwards(target < data.page);
                  setPage(target);
                }}
                onSize={(size) => {
                  setPageSize(size);
                  setPage(1);
                  setBackwards(true);
                }}
              />
            </>
          ) : loading ? (
            <LoadingSkeleton label="Loading customers" columns={6} />
          ) : (
            <Button onClick={refresh}>Retry</Button>
          ))}

        {tab === "Aging" && <AgingView branchId={branchId} />}
        {tab === "Licence reminders" && <RemindersView branchId={branchId} />}
      </section>

      {openId && (
        <CustomerDetailPanel
          branchId={branchId}
          customerId={openId}
          manage={manage}
          pharmacy={[tenant?.name, activeBranch?.name].filter(Boolean).join(" · ")}
          onClose={() => setOpenId("")}
          onEdit={(customer) => {
            setOpenId("");
            setFormError("");
            setEditing(customer);
          }}
          onBlock={toggleBlock}
          onChanged={refresh}
        />
      )}

      {editing !== undefined && (
        <CustomerForm
          key={editing?.id ?? "new"}
          editing={editing}
          busy={formBusy}
          error={formError}
          onClose={() => setEditing(undefined)}
          onSave={save}
        />
      )}

      {importing && (
        <ImportCustomers
          branchId={branchId}
          busy={false}
          close={() => setImporting(false)}
          complete={refresh}
        />
      )}
    </div>
  );
}

function SummaryCards({ summary }: { summary: CustomerList["summary"] }) {
  const cards = [
    { label: "Customers", value: String(summary.total), tone: "text-charcoal-900" },
    { label: "Outstanding", value: money(summary.outstandingPaisa), tone: "text-charcoal-900" },
    { label: "Overdue", value: money(summary.overduePaisa), tone: "text-warning-500" },
    { label: "Blocked", value: String(summary.blocked), tone: "text-danger-500" },
    { label: "Over limit", value: String(summary.overLimit), tone: "text-danger-500" },
    {
      label: "Licence alerts",
      value: String(summary.licenseExpiring + summary.licenseExpired),
      tone: "text-warning-500",
    },
  ];
  return (
    <section className={styles.metrics} aria-label="Customer summary">
      {cards.map((card) => (
        <div key={card.label} className="min-w-0 p-4">
          <p className="eyebrow">{card.label}</p>
          <p
            className={"mt-1 text-lg font-bold tabular-nums [overflow-wrap:anywhere] " + card.tone}
          >
            {card.value}
          </p>
        </div>
      ))}
    </section>
  );
}

function Utilisation({ row }: { row: CustomerRow }) {
  if (row.creditLimitPaisa === null)
    return <span className="text-small text-charcoal-500">No limit</span>;
  const percent =
    row.creditLimitPaisa === 0
      ? row.outstandingPaisa > 0
        ? 100
        : 0
      : Math.min(100, Math.round((row.outstandingPaisa / row.creditLimitPaisa) * 100));
  const colour =
    percent >= 100 ? "bg-danger-500" : percent >= 80 ? "bg-warning-500" : "bg-cobalt-500";
  return (
    <div className="min-w-28 space-y-1">
      <div className="flex justify-between text-[11px] text-charcoal-600">
        <span>{percent}%</span>
        <span>{money(row.creditLimitPaisa)}</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-pill bg-ivory-300" role="presentation">
        <div className={"h-full rounded-pill " + colour} style={{ width: percent + "%" }} />
      </div>
    </div>
  );
}

function StatusBadges({ row }: { row: CustomerRow }) {
  return (
    <div className="flex flex-wrap gap-1">
      {row.blocked && <Badge tone="danger">Blocked</Badge>}
      {row.creditLimitPaisa !== null && row.outstandingPaisa > row.creditLimitPaisa && (
        <Badge tone="danger">Over limit</Badge>
      )}
      {row.overduePaisa > 0 && <Badge tone="warning">Overdue {row.oldestOverdueDays}d</Badge>}
      {row.license.state === "EXPIRED" && <Badge tone="danger">Licence expired</Badge>}
      {row.license.state === "EXPIRING" && (
        <Badge tone="warning">
          Licence {row.license.daysLeft === 0 ? "today" : row.license.daysLeft + "d"}
        </Badge>
      )}
      {!row.blocked &&
        row.overduePaisa === 0 &&
        row.license.state !== "EXPIRED" &&
        row.license.state !== "EXPIRING" && <Badge tone="success">Current</Badge>}
    </div>
  );
}

function Pager({
  data,
  busy,
  onPage,
  onSize,
}: {
  data: CustomerList;
  busy: boolean;
  onPage: (value: number) => void;
  onSize: (value: number) => void;
}) {
  const { page, pageSize, total } = data;
  const last = Math.max(1, Math.ceil(total / pageSize));
  const start = Math.max(2, Math.min(page - 1, last - 3));
  const pages = Array.from({ length: last }, (_, i) => i + 1).filter(
    (n) => last <= 7 || n === 1 || n === last || (n >= start && n < start + 3),
  );
  return (
    <footer className="flex flex-wrap items-center justify-between gap-3 text-small text-charcoal-600">
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2">
          Rows per page
          <select
            className={selectStyle}
            style={{ width: "auto" }}
            value={pageSize}
            onChange={(e) => onSize(Number(e.target.value))}
          >
            {[10, 25, 50, 100].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
        <span aria-live="polite" className="tabular-nums">
          {total ? (page - 1) * pageSize + 1 : 0}–{Math.min(page * pageSize, total)} of {total}
        </span>
      </div>
      <nav className={styles.pages} aria-label="Customer pages" aria-busy={busy}>
        <button
          aria-label="Previous page"
          disabled={busy || page === 1}
          onClick={() => onPage(page - 1)}
        >
          ‹
        </button>
        {pages.map((n, i) => (
          <span key={n}>
            {i > 0 && n - pages[i - 1]! > 1 && <span aria-hidden="true">…</span>}
            <button
              aria-label={"Page " + n}
              aria-current={page === n ? "page" : undefined}
              aria-disabled={busy}
              onClick={() => {
                if (!busy && page !== n) onPage(n);
              }}
            >
              {n}
            </button>
          </span>
        ))}
        <button
          aria-label="Next page"
          disabled={busy || page === last}
          onClick={() => onPage(page + 1)}
        >
          ›
        </button>
      </nav>
    </footer>
  );
}

function Directory({
  motion,
  page,
  rows,
  loading,
  manage,
  onOpen,
  onEdit,
  onBlock,
}: {
  rows: CustomerRow[];
  loading: boolean;
  motion: string | undefined;
  page: number;
  manage: boolean;
  onOpen: (id: string) => void;
  onEdit: (customer: Customer) => void;
  onBlock: (customer: Customer, block: boolean) => Promise<void>;
}) {
  if (!rows.length && !loading) {
    return (
      <p className="py-6 text-center text-small text-charcoal-600">
        No customers match these filters.
      </p>
    );
  }
  return (
    <div className="overflow-x-auto rounded-lg border border-line-soft">
      <table
        aria-label="Customers"
        className={`w-full min-w-[960px] text-left text-small ${styles.directory}`}
      >
        <thead className="whitespace-nowrap bg-ivory-100 text-charcoal-600">
          <tr>
            {["Customer", "Contact", "Tax", "Drug licence", "Credit", "Status", "Actions"].map(
              (head) => (
                <th key={head} scope="col" className="px-3 py-3 font-semibold">
                  {head}
                </th>
              ),
            )}
          </tr>
        </thead>
        <tbody
          key={loading ? "loading" : page}
          className={`divide-y divide-line-soft ${loading ? "" : (motion ?? "")}`}
        >
          {loading && <SkeletonRows columns={7} label="Updating customer list" />}
          {!loading &&
            rows.map((row) => (
              <tr key={row.id} className="align-top hover:bg-ivory-100">
                <th scope="row" className="min-w-48 px-3 py-4 [overflow-wrap:anywhere]">
                  <button
                    className="text-left font-semibold text-cobalt-700 hover:underline"
                    onClick={() => onOpen(row.id)}
                  >
                    {row.name}
                  </button>
                  <p className="mt-1 text-[12px] font-normal text-charcoal-600">
                    {TYPE_LABEL[row.customerType] ?? row.customerType} · {row.saleCount} sales
                  </p>
                </th>
                <td className="min-w-36 px-3 py-4 [overflow-wrap:anywhere]">
                  {row.phone || "—"}
                  <p className="mt-1 text-[12px] text-charcoal-600">
                    {row.lastSaleAt ? "Last " + day(row.lastSaleAt) : "No sales yet"}
                  </p>
                </td>
                <td className="min-w-28 px-3 py-4">
                  {FILER_LABEL[row.filerStatus] ?? row.filerStatus}
                  <p className="mt-1 text-[12px] text-charcoal-600">NTN {row.ntn || "—"}</p>
                </td>
                <td className="min-w-36 px-3 py-4 [overflow-wrap:anywhere]">
                  {row.licenseNo || <span className="text-charcoal-500">Not recorded</span>}
                  {row.licenseExpiry && (
                    <p className="mt-1 text-[12px] text-charcoal-600">
                      Expires {row.licenseExpiry}
                    </p>
                  )}
                </td>
                <td className="min-w-40 px-3 py-4">
                  <p className="font-semibold tabular-nums">{money(row.outstandingPaisa)}</p>
                  <Utilisation row={row} />
                  <p className="mt-1 text-[12px] text-charcoal-600">
                    {row.creditDays === null ? "No terms" : row.creditDays + " days"}
                  </p>
                </td>
                <td className="min-w-32 px-3 py-4">
                  <StatusBadges row={row} />
                </td>
                <td className="px-3 py-4">
                  <div className={styles.actions}>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="size-11 p-0"
                      aria-label={"View " + row.name}
                      title="View ledger"
                      onClick={() => onOpen(row.id)}
                    >
                      <EyeIcon />
                    </Button>
                    {manage && (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="size-11 p-0"
                          aria-label={"Edit " + row.name}
                          title="Edit customer"
                          onClick={() => onEdit(row)}
                        >
                          <PencilIcon />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          className={
                            "w-9 px-0 " + (row.blocked ? "text-success-500" : "text-danger-500")
                          }
                          aria-label={(row.blocked ? "Unblock " : "Block ") + row.name}
                          title={row.blocked ? "Unblock account" : "Block account"}
                          onClick={() => void onBlock(row, !row.blocked)}
                        >
                          {row.blocked ? (
                            <UnlockIcon className="size-[18px] shrink-0" />
                          ) : (
                            <LockIcon className="size-[18px] shrink-0" />
                          )}
                        </Button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

function AgingView({ branchId }: { branchId: string }) {
  const [report, setReport] = useState<AgingReport>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    customerApi
      .aging(branchId)
      .then((result) => {
        if (live) setReport(result);
      })
      .catch((caught) => {
        if (live) setError(messageOf(caught, "Could not load the aging report"));
      });
    return () => {
      live = false;
    };
  }, [branchId]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  if (!report) return <LoadingSkeleton label="Loading aging report" columns={6} />;
  const buckets = ["0-30", "31-60", "61-90", "90+"] as const;
  const csv = [
    ["Customer", "Phone", "Terms", ...buckets, "Total", "Invoices"],
    ...report.customers.map((row) => [
      row.name,
      row.phone,
      row.creditDays === null ? "" : String(row.creditDays),
      ...buckets.map((bucket) => (row.buckets[bucket] / 100).toFixed(2)),
      (row.totalPaisa / 100).toFixed(2),
      String(row.openInvoiceCount),
    ]),
  ]
    .map((line) => line.map((cell) => '"' + cell.replaceAll('"', '""') + '"').join(","))
    .join("\r\n");
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-h3 font-bold">Receivables aging</h2>
          <p className="text-small text-charcoal-600">
            Open invoices by age · generated {dateTime(report.generatedAt)}
          </p>
        </div>
        <a
          className="font-semibold text-cobalt-700"
          download="receivables-aging.csv"
          href={"data:text/csv;charset=utf-8," + encodeURIComponent(csv)}
        >
          Download CSV
        </a>
      </div>
      {!report.customers.length ? (
        <p className="py-6 text-center text-small text-charcoal-600">No open receivables. Good.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line-soft">
          <table
            aria-label="Receivables aging"
            className="w-full min-w-[760px] text-left text-small"
          >
            <thead className="bg-ivory-100 text-charcoal-600">
              <tr>
                <th className="px-3 py-3 font-semibold">Customer</th>
                <th className="px-3 py-3 font-semibold">Terms</th>
                {buckets.map((bucket) => (
                  <th key={bucket} className="px-3 py-3 text-right font-semibold">
                    {bucket} days
                  </th>
                ))}
                <th className="px-3 py-3 text-right font-semibold">Total</th>
                <th className="px-3 py-3 text-right font-semibold">Invoices</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {report.customers.map((row) => (
                <tr key={row.id} className="hover:bg-ivory-100">
                  <th scope="row" className="min-w-44 px-3 py-3 [overflow-wrap:anywhere]">
                    {row.name}
                    <p className="text-[12px] font-normal text-charcoal-600">
                      {TYPE_LABEL[row.customerType] ?? row.customerType}
                    </p>
                  </th>
                  <td className="whitespace-nowrap px-3 py-3">
                    {row.creditDays === null ? "—" : row.creditDays + " days"}
                  </td>
                  {buckets.map((bucket) => (
                    <td
                      key={bucket}
                      className="whitespace-nowrap px-3 py-3 text-right tabular-nums"
                    >
                      {row.buckets[bucket] ? money(row.buckets[bucket]) : "—"}
                    </td>
                  ))}
                  <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums">
                    {money(row.totalPaisa)}
                  </td>
                  <td className="px-3 py-3 text-right tabular-nums">{row.openInvoiceCount}</td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-line-strong bg-ivory-100 font-semibold">
              <tr>
                <td className="px-3 py-3" colSpan={2}>
                  Total
                </td>
                {buckets.map((bucket) => (
                  <td key={bucket} className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                    {money(report.totals[bucket])}
                  </td>
                ))}
                <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
                  {money(buckets.reduce((sum, bucket) => sum + report.totals[bucket], 0))}
                </td>
                <td />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}

function RemindersView({ branchId }: { branchId: string }) {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Reminders>();
  const [error, setError] = useState("");
  useEffect(() => {
    let live = true;
    setError("");
    customerApi
      .reminders(branchId, days)
      .then((result) => {
        if (live) setData(result);
      })
      .catch((caught) => {
        if (live) setError(messageOf(caught, "Could not load licence reminders"));
      });
    return () => {
      live = false;
    };
  }, [branchId, days]);
  if (error) return <Alert tone="danger">{error}</Alert>;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-h3 font-bold">Drug licence reminders</h2>
          <p className="text-small text-charcoal-600">
            Expired licences block credit sales; expiring licences warn at the till.
          </p>
        </div>
        <label className="text-small font-semibold text-charcoal-800">
          Expiring within
          <select
            className={selectStyle + " ml-2"}
            style={{ width: "auto" }}
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
          >
            {[15, 30, 60, 90].map((value) => (
              <option key={value} value={value}>
                {value} days
              </option>
            ))}
          </select>
        </label>
      </div>
      {!data ? (
        !error && <LoadingSkeleton label="Loading reminders" columns={5} />
      ) : (
        <>
          <ReminderTable title="Expired" tone="danger" rows={data.expired} />
          <ReminderTable title="Expiring" tone="warning" rows={data.expiring} />
        </>
      )}
    </div>
  );
}

function ReminderTable({
  title,
  tone,
  rows,
}: {
  title: string;
  tone: "danger" | "warning";
  rows: Reminders["expired"];
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-h3 font-semibold">
        {title} <span className="text-small font-normal text-charcoal-600">({rows.length})</span>
      </h3>
      {!rows.length ? (
        <p className="text-small text-charcoal-600">None.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line-soft">
          <table className="w-full min-w-[560px] text-left text-small">
            <thead className="bg-ivory-100 text-charcoal-600">
              <tr>
                {["Customer", "Licence", "Expiry", "Days", "Outstanding", "Account"].map((head) => (
                  <th key={head} className="px-3 py-3 font-semibold">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {rows.map((row) => (
                <tr key={row.id}>
                  <th scope="row" className="px-3 py-3 [overflow-wrap:anywhere]">
                    {row.name}
                    <p className="text-[12px] font-normal text-charcoal-600">{row.phone || "—"}</p>
                  </th>
                  <td className="px-3 py-3">{row.licenseNo || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3">{row.licenseExpiry ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-3">
                    {row.license.daysLeft === null
                      ? "—"
                      : row.license.daysLeft < 0
                        ? Math.abs(row.license.daysLeft) + " ago"
                        : row.license.daysLeft === 0
                          ? "Today"
                          : row.license.daysLeft + " left"}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 tabular-nums">
                    {money(row.outstandingPaisa)}
                  </td>
                  <td className="px-3 py-3">
                    {row.blocked ? (
                      <Badge tone="danger">Blocked</Badge>
                    ) : (
                      <Badge tone={tone}>Open</Badge>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function CustomerDetailPanel({
  branchId,
  customerId,
  manage,
  pharmacy,
  onClose,
  onEdit,
  onBlock,
  onChanged,
}: {
  branchId: string;
  customerId: string;
  manage: boolean;
  pharmacy: string;
  onClose: () => void;
  onEdit: (customer: Customer) => void;
  onBlock: (customer: Customer, block: boolean) => Promise<void>;
  onChanged: () => void;
}) {
  const [detail, setDetail] = useState<CustomerDetail>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let live = true;
    setError("");
    customerApi
      .detail(branchId, customerId)
      .then((result) => {
        if (live) setDetail(result);
      })
      .catch((caught) => {
        if (live) setError(messageOf(caught, "Could not load the customer"));
      });
    return () => {
      live = false;
    };
  }, [branchId, customerId, revision]);

  const reload = () => {
    setRevision((value) => value + 1);
    onChanged();
  };

  return (
    <Panel
      title={detail ? detail.customer.name : "Customer"}
      close={onClose}
      busy={busy}
      wide
      footer={
        detail ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              {manage && (
                <Button
                  variant="mist"
                  size="sm"
                  leadingIcon={<PencilIcon />}
                  onClick={() => onEdit(detail.customer)}
                >
                  Edit customer
                </Button>
              )}
              {manage && (
                <Button
                  variant={detail.customer.blocked ? "mist" : "ghost"}
                  size="sm"
                  className={detail.customer.blocked ? "text-success-500" : "text-danger-500"}
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    await onBlock(detail.customer, !detail.customer.blocked);
                    setBusy(false);
                    reload();
                  }}
                >
                  {detail.customer.blocked ? "Unblock account" : "Block account"}
                </Button>
              )}
            </div>
            <span className="text-small text-charcoal-600">
              {TYPE_LABEL[detail.customer.customerType]}
            </span>
          </div>
        ) : undefined
      }
    >
      {error && <Alert tone="danger">{error}</Alert>}
      {!detail ? (
        !error && <LoadingSkeleton label="Loading customer" variant="form" />
      ) : (
        <>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1 text-small text-charcoal-600">
              <p>
                {detail.customer.phone || "No phone"} · {FILER_LABEL[detail.customer.filerStatus]}
              </p>
              <p>
                NTN {detail.customer.ntn || "—"} · STRN {detail.customer.strn || "—"}
              </p>
              <p>
                Licence {detail.customer.licenseNo || "—"}
                {detail.customer.licenseExpiry ? " · expires " + detail.customer.licenseExpiry : ""}
              </p>
            </div>
            <StatusBadges
              row={{
                ...detail.customer,
                outstandingPaisa: detail.credit.outstandingPaisa,
                overduePaisa: detail.credit.overduePaisa,
                oldestOverdueDays: detail.credit.oldestOverdueDays,
                openInvoiceCount: detail.credit.openInvoiceCount,
                license: detail.credit.license,
                saleCount: detail.sales.length,
                lastSaleAt: detail.sales[0]?.createdAt ?? null,
              }}
            />
          </div>

          <CreditPanel detail={detail} />

          {(detail.credit.reasons.length > 0 || detail.credit.warnings.length > 0) && (
            <div className="space-y-1 text-small">
              {detail.credit.reasons.map((reason) => (
                <p key={reason} className="font-semibold text-danger-500">
                  {reason}
                </p>
              ))}
              {detail.credit.warnings.map((warning) => (
                <p key={warning} className="text-warning-500">
                  {warning}
                </p>
              ))}
            </div>
          )}

          <AgingStrip aging={detail.aging} />

          <OpenInvoices detail={detail} />

          {manage && detail.credit.outstandingPaisa > 0 && (
            <PaymentForm
              branchId={branchId}
              detail={detail}
              onPaid={() => {
                reload();
                setDetail(undefined);
              }}
            />
          )}

          <StatementExport
            branchId={branchId}
            customerId={detail.customer.id}
            pharmacy={pharmacy}
          />

          <details>
            <summary className="cursor-pointer font-semibold">
              Customer ledger · latest {detail.entries.length} entries
            </summary>
            <div className="mt-3 overflow-x-auto rounded-lg border border-line-soft">
              <table className="w-full min-w-[560px] text-left text-small">
                <thead className="bg-ivory-100 text-charcoal-600">
                  <tr>
                    {["Date", "Entry", "Reference", "Debit", "Credit"].map((head) => (
                      <th key={head} className="px-3 py-2 font-semibold">
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {detail.entries.map((entry) => (
                    <tr key={entry.id}>
                      <td className="whitespace-nowrap px-3 py-2">{day(entry.createdAt)}</td>
                      <td className="px-3 py-2">{entry.type}</td>
                      <td className="px-3 py-2 [overflow-wrap:anywhere]">
                        {entry.reference ?? "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {entry.debitPaisa ? money(entry.debitPaisa) : "—"}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {entry.creditPaisa ? money(entry.creditPaisa) : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!detail.entries.length && (
                <p className="p-3 text-small text-charcoal-600">No ledger entries yet.</p>
              )}
            </div>
          </details>

          <details>
            <summary className="cursor-pointer font-semibold">
              Sales history · latest {detail.sales.length}
            </summary>
            <div className="mt-3 overflow-x-auto rounded-lg border border-line-soft">
              <table className="w-full min-w-[620px] text-left text-small">
                <thead className="bg-ivory-100 text-charcoal-600">
                  <tr>
                    {["Invoice", "Date", "Total", "Paid", "Due", "Status"].map((head) => (
                      <th key={head} className="px-3 py-2 font-semibold">
                        {head}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line-soft">
                  {detail.sales.map((sale) => (
                    <tr key={sale.id}>
                      <th scope="row" className="px-3 py-2 font-semibold">
                        {sale.number}
                      </th>
                      <td className="whitespace-nowrap px-3 py-2">{day(sale.createdAt)}</td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {money(sale.totalPaisa)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {money(sale.paidPaisa ?? 0)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                        {money(sale.duePaisa)}
                      </td>
                      <td className="px-3 py-2">
                        <Badge
                          tone={
                            sale.status === "PAID"
                              ? "success"
                              : sale.status === "PARTIAL"
                                ? "warning"
                                : "neutral"
                          }
                        >
                          {sale.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {!detail.sales.length && (
                <p className="p-3 text-small text-charcoal-600">No sales yet.</p>
              )}
            </div>
          </details>
        </>
      )}
    </Panel>
  );
}

function CreditPanel({ detail }: { detail: CustomerDetail }) {
  const credit = detail.credit;
  const percent =
    credit.utilizationBps === null ? null : Math.min(100, Math.round(credit.utilizationBps / 100));
  const colour =
    percent === null
      ? "bg-cobalt-500"
      : percent >= 100
        ? "bg-danger-500"
        : percent >= 80
          ? "bg-warning-500"
          : "bg-cobalt-500";
  return (
    <section className="grid gap-3 rounded-lg border border-line-soft p-4 sm:grid-cols-2 lg:grid-cols-4">
      <div>
        <p className="eyebrow">Credit limit</p>
        <p className="mt-1 font-bold tabular-nums">
          {credit.creditLimitPaisa === null ? "No limit" : money(credit.creditLimitPaisa)}
        </p>
      </div>
      <div>
        <p className="eyebrow">Outstanding</p>
        <p className="mt-1 font-bold tabular-nums">{money(credit.outstandingPaisa)}</p>
      </div>
      <div>
        <p className="eyebrow">Available</p>
        <p className="mt-1 font-bold tabular-nums">
          {credit.availablePaisa === null ? "—" : money(credit.availablePaisa)}
        </p>
      </div>
      <div>
        <p className="eyebrow">Overdue</p>
        <p
          className={
            "mt-1 font-bold tabular-nums " + (credit.overduePaisa ? "text-warning-500" : "")
          }
        >
          {money(credit.overduePaisa)}
        </p>
      </div>
      <div className="sm:col-span-2 lg:col-span-4">
        <div className="flex items-center justify-between text-small text-charcoal-600">
          <span>Credit utilisation</span>
          <span>
            {percent === null ? "Not set" : percent + "%"}
            {credit.creditDays === null ? "" : " · Terms " + credit.creditDays + " days"}
          </span>
        </div>
        <div className="mt-1 h-2 overflow-hidden rounded-pill bg-ivory-300">
          <div
            className={"h-full rounded-pill " + colour}
            style={{ width: (percent ?? 0) + "%" }}
          />
        </div>
      </div>
    </section>
  );
}

function AgingStrip({ aging }: { aging: CustomerDetail["aging"] }) {
  return (
    <div className="grid grid-cols-2 gap-2 text-small sm:grid-cols-4">
      {(["0-30", "31-60", "61-90", "90+"] as const).map((bucket) => (
        <div key={bucket} className="rounded-lg bg-ivory-100 p-3">
          <p className="text-charcoal-600">{bucket} days</p>
          <p className="mt-1 font-semibold tabular-nums">{money(aging[bucket])}</p>
        </div>
      ))}
    </div>
  );
}

function OpenInvoices({ detail }: { detail: CustomerDetail }) {
  return (
    <section className="space-y-2">
      <h3 className="text-h3 font-semibold">Open invoices</h3>
      {!detail.invoices.length ? (
        <p className="text-small text-charcoal-600">No open invoices. Account is settled.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-line-soft">
          <table className="w-full min-w-[560px] text-left text-small">
            <thead className="bg-ivory-100 text-charcoal-600">
              <tr>
                {["Invoice", "Date", "Total", "Due", "Age", "Source"].map((head) => (
                  <th key={head} className="px-3 py-2 font-semibold">
                    {head}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {detail.invoices.map((invoice) => (
                <tr key={invoice.id}>
                  <th scope="row" className="px-3 py-2 font-semibold [overflow-wrap:anywhere]">
                    {invoice.number}
                  </th>
                  <td className="whitespace-nowrap px-3 py-2">{day(invoice.createdAt)}</td>
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums">
                    {money(invoice.totalPaisa)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-semibold tabular-nums">
                    {money(invoice.duePaisa)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{invoice.days} days</td>
                  <td className="px-3 py-2">
                    <Badge tone={invoice.source === "OPENING" ? "neutral" : "cobalt"}>
                      {invoice.source === "OPENING" ? "Opening" : "Sale"}
                    </Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function PaymentForm({
  branchId,
  detail,
  onPaid,
}: {
  branchId: string;
  detail: CustomerDetail;
  onPaid: () => void;
}) {
  const invoices = detail.invoices;
  const first = invoices[0];
  const [saleId, setSaleId] = useState("");
  const [method, setMethod] = useState("CASH");
  const [amount, setAmount] = useState(
    ((first?.duePaisa ?? detail.credit.outstandingPaisa) / 100).toFixed(2),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef("");

  useEffect(() => {
    requestId.current = "";
  }, [saleId, method, amount]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!/^\d{1,10}(\.\d{1,2})?$/.test(amount)) {
      setError("Enter rupees with up to two decimals");
      return;
    }
    const paisa = Math.round(Number(amount) * 100);
    if (!paisa) {
      setError("Enter a positive amount");
      return;
    }
    setBusy(true);
    setError("");
    requestId.current ||= crypto.randomUUID();
    try {
      await customerApi.pay(branchId, {
        requestId: requestId.current,
        customerId: detail.customer.id,
        saleId: saleId || undefined,
        method,
        amount,
      });
      requestId.current = "";
      success("Payment recorded");
      onPaid();
    } catch (caught) {
      setError(messageOf(caught, "Could not record the payment"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3 rounded-lg border border-line-soft p-4" onSubmit={submit}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-h3 font-semibold">Receive payment</h3>
        <span className="text-small text-charcoal-600">
          Outstanding {money(detail.credit.outstandingPaisa)}
        </span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="space-y-1.5 sm:col-span-3">
          <span className="block text-small font-semibold text-charcoal-800">Apply to invoice</span>
          <select
            className={selectStyle}
            value={saleId}
            onChange={(event) => {
              const value = event.target.value;
              setSaleId(value);
              const invoice = invoices.find((row) => row.id === value);
              setAmount(((invoice?.duePaisa ?? detail.credit.outstandingPaisa) / 100).toFixed(2));
            }}
          >
            <option value="">Oldest invoices first (FIFO)</option>
            {invoices.map((invoice) => (
              <option key={invoice.id} value={invoice.id}>
                {invoice.number} · {money(invoice.duePaisa)} · {invoice.days} days
              </option>
            ))}
          </select>
        </label>
        <Field
          label="Amount (Rs)"
          inputMode="decimal"
          pattern="\d{1,10}(\.\d{1,2})?"
          required
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
        />
        <label className="space-y-1.5">
          <span className="block text-small font-semibold text-charcoal-800">Method</span>
          <select
            className={selectStyle}
            value={method}
            onChange={(event) => setMethod(event.target.value)}
          >
            {["CASH", "CARD", "WALLET", "BANK", "CHEQUE"].map((value) => (
              <option key={value} value={value}>
                {value.charAt(0) + value.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" className="self-end" disabled={busy}>
          {busy ? "Recording…" : "Record payment"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-small font-medium text-danger-500">
          {error}
        </p>
      )}
    </form>
  );
}

function StatementExport({
  branchId,
  customerId,
  pharmacy,
}: {
  branchId: string;
  customerId: string;
  pharmacy: string;
}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<File>();

  async function generate() {
    setBusy(true);
    setError("");
    try {
      const statement = await customerApi.statement(branchId, customerId, {
        from: from || undefined,
        to: to || undefined,
      });
      setFile(await statementPdf(statement, pharmacy || "Pharmix"));
      success("Statement PDF ready");
    } catch (caught) {
      setError(messageOf(caught, "Could not build the statement"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="space-y-3 rounded-lg border border-line-soft p-4">
      <h3 className="text-h3 font-semibold">Statement</h3>
      <div className="flex flex-wrap items-end gap-3">
        <Field
          label="From"
          type="date"
          value={from}
          onChange={(event) => setFrom(event.target.value)}
          className="w-auto"
        />
        <Field
          label="To"
          type="date"
          value={to}
          onChange={(event) => setTo(event.target.value)}
          className="w-auto"
        />
        <Button variant="mist" disabled={busy} onClick={() => void generate()}>
          {busy ? "Building…" : "Download PDF"}
        </Button>
        {file && (
          <Button
            onClick={() => {
              const link = document.createElement("a");
              link.href = URL.createObjectURL(file);
              link.download = file.name;
              link.click();
              setTimeout(() => URL.revokeObjectURL(link.href), 30_000);
            }}
          >
            Save {file.name}
          </Button>
        )}
      </div>
      <p className="text-small text-charcoal-600">
        Leave the dates blank for the full ledger. Balances include opening balances and payments.
      </p>
      {error && (
        <p role="alert" className="text-small font-medium text-danger-500">
          {error}
        </p>
      )}
    </section>
  );
}
