"use client";

import { useEffect, useRef, useState } from "react";
import { formatPKR } from "@pharmix/shared";
import { request, messageOf } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { Alert } from "@/components/ui/alert";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { useSession } from "./session";
import { WholesaleReturns } from "./wholesale-returns";
import { selectStyle } from "../catalog/data";

type Item = { medicineId: string; unit: string; quantity: number };
type Medicine = {
  id: string;
  brand: string;
  generic: string;
  formula: string | null;
  strength: string;
  form: string;
  units: { name: string; factor: number }[];
};
type Saved = { id: string; number: string; totalPaisa: number; paidPaisa: number; status: string };
type Data = {
  customers: { id: string; name: string; phone: string; blocked: boolean }[];
  medicines: Medicine[];
  recent: (Saved & { customer: { name: string }; createdAt: string })[];
};
type Quote = {
  version: string;
  subtotalPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  lines: {
    list: string;
    scheme: string | null;
    paidUnits: number;
    bonus: number;
    rate: number;
    discount: number;
    total: number;
  }[];
  credit: {
    blocked: boolean;
    reasons: string[];
    warnings: string[];
    availablePaisa: number | null;
    overduePaisa: number;
    license: { state: string };
  };
  fbrRequired: boolean;
  canOverride: boolean;
};

const money = (paisa: number) => formatPKR(BigInt(paisa));
const medicineName = (medicine: Medicine) =>
  [medicine.brand, medicine.strength, medicine.form].filter(Boolean).join(" ");

export function Wholesale() {
  const { features, activeBranch } = useSession();
  const [returnsOpen, setReturnsOpen] = useState(false);
  const [initialSale, setInitialSale] = useState<string>();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setReturnsOpen(params.get("tab") === "returns");
    const sale = params.get("sale");
    if (sale) {
      setInitialSale(sale);
      setReturnsOpen(true);
    }
  }, []);
  if (!features["wholesale.invoicing"])
    return <Alert tone="danger">Wholesale invoicing is unavailable for your pharmacy.</Alert>;
  if (!activeBranch) return <p>Select a branch to create an invoice.</p>;
  return (
    <div className="space-y-4">
      <nav aria-label="Wholesale invoicing" className="flex flex-wrap gap-2">
        <Button
          variant={returnsOpen ? "mist" : "primary"}
          aria-pressed={!returnsOpen}
          onClick={() => setReturnsOpen(false)}
        >
          Invoices
        </Button>
        <Button
          variant={returnsOpen ? "primary" : "mist"}
          aria-pressed={returnsOpen}
          onClick={() => setReturnsOpen(true)}
        >
          Returns & claims
        </Button>
      </nav>
      <div hidden={returnsOpen}>
        <Workspace key={activeBranch.id} branchId={activeBranch.id} />
      </div>
      {returnsOpen && (
        <WholesaleReturns
          key={activeBranch.id}
          branchId={activeBranch.id}
          initialSaleId={initialSale}
        />
      )}
    </div>
  );
}

function Workspace({ branchId }: { branchId: string }) {
  const path = "/wholesale/" + branchId;
  const [data, setData] = useState<Data>();
  const [customerId, setCustomer] = useState("");
  const [items, setItems] = useState<Item[]>([]);
  const [quote, setQuote] = useState<Quote>();
  const [saved, setSaved] = useState<Saved>();
  const [payment, setPayment] = useState<"CREDIT" | "CASH">("CREDIT");
  const [overrideCredit, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const requestId = useRef("");
  const search = useLocalSearch();
  useEffect(() => {
    let active = true;
    request<Data>(path)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((cause) => {
        if (active) setError(messageOf(cause, "Could not load wholesale invoicing"));
      });
    return () => {
      active = false;
    };
  }, [path, revision]);

  function invalidate() {
    setQuote(undefined);
    setOverride(false);
    setError("");
    setSaved(undefined);
    requestId.current = "";
  }

  function update(next: Item[]) {
    invalidate();
    setItems(next);
  }

  async function preview() {
    setBusy(true);
    invalidate();
    try {
      setQuote(await request<Quote>(path + "/quote", { body: { customerId, items } }));
    } catch (cause) {
      setError(messageOf(cause, "Could not preview the invoice"));
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    if (!quote) return;
    requestId.current ||= crypto.randomUUID();
    setBusy(true);
    setError("");
    try {
      const result = await request<Saved>(path + "/checkout", {
        body: {
          invoice: { customerId, items },
          version: quote.version,
          requestId: requestId.current,
          payment,
          overrideCredit,
        },
      });
      invalidate();
      setSaved(result);
      setItems([]);
      refresh((count) => count + 1);
    } catch (cause) {
      setError(messageOf(cause, "Could not save the invoice"));
    } finally {
      setBusy(false);
    }
  }

  const selected = new Set(items.map((item) => item.medicineId));
  const medicines = new Map(data?.medicines.map((medicine) => [medicine.id, medicine]));
  const matches =
    data?.medicines
      .filter((medicine) => {
        if (selected.has(medicine.id)) return false;
        const hay = [medicineName(medicine), medicine.generic, medicine.formula]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return hay.includes(search.term);
      })
      .slice(0, 12) ?? [];
  const creditWarning =
    quote?.credit.license.state === "EXPIRED" ||
    (payment === "CREDIT" &&
      quote &&
      (quote.credit.overduePaisa > 0 ||
        (quote.credit.availablePaisa !== null && quote.totalPaisa > quote.credit.availablePaisa)));

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-h1 font-extrabold">Wholesale invoicing</h1>
        <p className="text-small text-charcoal-600">
          Select a customer, add medicines and review rates before saving.
        </p>
      </header>
      <p className="rounded-xl border border-line-soft bg-ivory-100 p-4 text-small">
        Invoices in this phase are recorded before tax. FBR posting is unavailable.
      </p>
      {saved && (
        <p role="status" className="rounded-xl border border-line-soft bg-white p-4 font-semibold">
          Invoice {saved.number} saved · {money(saved.totalPaisa)}
        </p>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {!data &&
        (error ? (
          <Button
            onClick={() => {
              setError("");
              refresh((value) => value + 1);
            }}
          >
            Retry
          </Button>
        ) : (
          <LoadingSkeleton label="Loading wholesale invoicing" variant="form" rows={6} />
        ))}
      {data && (
        <fieldset disabled={busy} className="surface min-w-0 space-y-5 p-4 sm:p-6">
          <label className="block max-w-lg text-small font-semibold">
            Customer{" "}
            <span aria-hidden="true" className="text-danger-500">
              *
            </span>
            <select
              className={selectStyle}
              value={customerId}
              onChange={(event) => {
                setCustomer(event.target.value);
                invalidate();
              }}
            >
              <option value="">Select a customer</option>
              {data.customers.map((customer) => (
                <option key={customer.id} value={customer.id} disabled={customer.blocked}>
                  {customer.name}
                  {customer.phone && " · " + customer.phone}
                  {customer.blocked && " · Blocked"}
                </option>
              ))}
            </select>
          </label>
          {customerId && (
            <>
              <div className="space-y-2">
                <SearchField
                  label="Find a medicine"
                  placeholder="Brand, generic, salt/formula"
                  value={search.query}
                  onChange={(event) => search.search(event.target.value)}
                />
                {search.term && (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {matches.map((medicine) => (
                      <Button
                        key={medicine.id}
                        variant="mist"
                        disabled={items.length >= 50 || !medicine.units.length}
                        onClick={() => {
                          const unit = medicine.units[0];
                          if (unit)
                            update([
                              ...items,
                              { medicineId: medicine.id, unit: unit.name, quantity: 1 },
                            ]);
                          search.search("");
                        }}
                      >
                        Add {medicineName(medicine)}
                      </Button>
                    ))}
                    {!matches.length && <p className="text-small">No matching medicines to add.</p>}
                  </div>
                )}
              </div>
              <div className="overflow-auto rounded-xl border border-line-soft">
                <table className="w-full text-left text-small">
                  <caption className="sr-only">Wholesale invoice items</caption>
                  <thead className="bg-cobalt-50 text-cobalt-700">
                    <tr>
                      {[
                        "Medicine",
                        "Unit",
                        "Quantity",
                        "Rate per base unit",
                        "Discount",
                        "Bonus units",
                        "Line total",
                        "Actions",
                      ].map((label) => (
                        <th key={label} scope="col" className="whitespace-nowrap px-3 py-3">
                          {label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line-soft">
                    {items.map((item, index) => {
                      const medicine = medicines.get(item.medicineId)!;
                      const line = quote?.lines[index];
                      function edit(changes: Partial<Item>) {
                        update(
                          items.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, ...changes } : row,
                          ),
                        );
                      }
                      return (
                        <tr key={item.medicineId}>
                          <th scope="row" className="min-w-40 px-3 py-3">
                            {medicineName(medicine)}
                            {line && (
                              <span className="block text-xs font-normal text-charcoal-600">
                                {[line.list, line.scheme].filter(Boolean).join(" · ")}
                              </span>
                            )}
                          </th>
                          <td className="min-w-36 px-3 py-3">
                            <select
                              aria-label={"Unit for " + medicineName(medicine)}
                              className={selectStyle}
                              value={item.unit}
                              onChange={(event) => edit({ unit: event.target.value })}
                            >
                              {medicine.units.map((unit) => (
                                <option key={unit.name} value={unit.name}>
                                  {unit.name}
                                  {unit.factor > 1 ? " × " + unit.factor : ""}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="px-3 py-3">
                            <input
                              aria-label={"Quantity for " + medicineName(medicine)}
                              className="w-20 rounded-lg border border-line-soft p-2"
                              type="number"
                              min={1}
                              max={100000}
                              value={item.quantity || ""}
                              onChange={(event) => edit({ quantity: Number(event.target.value) })}
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            {line ? money(line.rate) : "—"}
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            {line ? money(line.discount) : "—"}
                          </td>
                          <td className="px-3 py-3">{line?.bonus ?? "—"}</td>
                          <td className="whitespace-nowrap px-3 py-3 font-semibold">
                            {line ? money(line.total) : "—"}
                          </td>
                          <td className="px-3 py-3">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={"Remove " + medicineName(medicine)}
                              onClick={() => update(items.filter((_, i) => i !== index))}
                            >
                              Remove
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!items.length && (
                  <p className="p-5 text-small text-charcoal-600">
                    Search for a medicine to add your first line.
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-small text-charcoal-600">{items.length} / 50 items</span>
                <Button
                  variant="mist"
                  disabled={
                    !items.length ||
                    items.some(
                      (item) =>
                        !Number.isInteger(item.quantity) ||
                        item.quantity < 1 ||
                        item.quantity > 100000,
                    )
                  }
                  onClick={() => void preview()}
                >
                  Preview invoice
                </Button>
              </div>
            </>
          )}
          {quote && (
            <div className="space-y-3 rounded-xl border border-line-soft bg-cobalt-50 p-4">
              <dl className="grid gap-3 text-small sm:grid-cols-3">
                {[
                  ["Subtotal", quote.subtotalPaisa],
                  ["Trade discount", quote.discountPaisa],
                  ["Total before tax", quote.totalPaisa],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="text-lg font-bold tabular-nums">{money(Number(value))}</dd>
                  </div>
                ))}
              </dl>
              <label className="block max-w-56 text-small font-semibold">
                Payment
                <select
                  className={selectStyle}
                  value={payment}
                  onChange={(event) => {
                    setPayment(event.target.value === "CASH" ? "CASH" : "CREDIT");
                    setOverride(false);
                  }}
                >
                  <option value="CREDIT">On credit</option>
                  <option value="CASH">Paid in cash</option>
                </select>
              </label>
              {quote.credit.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
              {quote.credit.blocked && (
                <Alert tone="danger">Unblock this customer before billing.</Alert>
              )}
              {creditWarning && !quote.credit.blocked && (
                <Alert tone="danger">
                  {quote.credit.license.state === "EXPIRED" ? "Drug licence expired. " : ""}
                  {payment === "CREDIT" && quote.credit.overduePaisa > 0 ? "Overdue balance. " : ""}
                  {payment === "CREDIT" &&
                  quote.credit.availablePaisa !== null &&
                  quote.totalPaisa > quote.credit.availablePaisa
                    ? "Credit limit exceeded."
                    : ""}
                </Alert>
              )}
              {creditWarning && quote.canOverride && !quote.credit.blocked && (
                <label className="flex items-center gap-2 text-small">
                  <input
                    type="checkbox"
                    checked={overrideCredit}
                    onChange={(event) => setOverride(event.target.checked)}
                  />
                  Approve credit or licence override
                </label>
              )}
              {quote.fbrRequired && (
                <Alert tone="danger">This pharmacy requires FBR support before posting.</Alert>
              )}
              <Button
                onClick={() => void save()}
                disabled={
                  quote.fbrRequired ||
                  quote.credit.blocked ||
                  Boolean(creditWarning && (!quote.canOverride || !overrideCredit)) ||
                  quote.totalPaisa <= 0
                }
              >
                Save invoice
              </Button>
            </div>
          )}
        </fieldset>
      )}
      {!!data?.recent.length && (
        <section className="surface space-y-3 p-4 sm:p-6">
          <h2 className="text-h3 font-bold">Recent wholesale invoices</h2>
          <ul className="divide-y divide-line-soft">
            {data.recent.map((invoice) => (
              <li
                className="flex flex-wrap items-center justify-between gap-2 py-3 text-small"
                key={invoice.id}
              >
                <div>
                  <strong>{invoice.number}</strong>
                  <p>
                    {invoice.customer.name} ·{" "}
                    {new Date(invoice.createdAt).toLocaleDateString("en-PK")}
                  </p>
                </div>
                <div className="text-right">
                  <strong>{money(invoice.totalPaisa)}</strong>
                  <p>{invoice.paidPaisa === invoice.totalPaisa ? "Paid" : "On credit"}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
