"use client";

import { useEffect, useRef, useState } from "react";
import { SearchField } from "@/components/ui/search-field";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { formatPKR, fromPaisa, toPaisa } from "@pharmix/shared";
import { request, messageOf } from "@/lib/api";
import { success } from "@/lib/notifications";
import Link from "next/link";
import {
  LedgerIcon,
  PlusIcon,
  PrinterIcon,
  SearchIcon,
  TrashIcon,
  UserIcon,
} from "@/components/ui/icons";
import { Field } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { PurchaseDialog as Dialog } from "../purchasing/purchase-dialog";
import { labelStyle, selectStyle } from "../catalog/data";
import { useSession } from "./session";
import { Receipts } from "./receipts";
import { Customers, Shifts } from "./retail-desk";

type Product = {
  id: string;
  brand: string;
  generic: string;
  form: string;
  strength: string;
  barcode: string | null;
  unit: string;
  pricePaisa: number;
  controlled: boolean;
  prescriptionRequired: boolean;
  units: { name: string; factor: number }[];
  stockBatchRows: { id: string; batchNo: string; expiry: string; quantity: number }[];
};
type Item = {
  medicineId: string;
  unit: string;
  quantity: number;
  discountBps: number;
  batchId?: string;
};
type Cart = { items: Item[]; discountBps: number; buyerType: string; customerId?: string };
type Quote = {
  version: string;
  subtotalPaisa: number;
  discountPaisa: number;
  taxPaisa: number;
  roundOffPaisa: number;
  totalPaisa: number;
  credit?: Credit | null;
  items: {
    index: number;
    batchId: string;
    batchNo: string;
    expiry: string;
    quantity: number;
    lineTotalPaisa: number;
  }[];
};
type Credit = {
  customerName: string;
  customerType: string;
  blocked: boolean;
  creditLimitPaisa: number | null;
  creditDays: number | null;
  outstandingPaisa: number;
  overduePaisa: number;
  oldestOverdueDays: number;
  openInvoiceCount: number;
  utilizationBps: number | null;
  availablePaisa: number | null;
  license: { no: string | null; expiry: string | null; state: string; daysLeft: number | null };
  reasons: string[];
  warnings: string[];
  canOverride: boolean;
};
type Held = { id: string; createdAt: string; count: number };
type Invoice = { id: string; number: string; totalPaisa: number; fiscalYear: string };
const empty: Cart = { items: [], discountBps: 0, buyerType: "UNREGISTERED" };
const methods = { CASH: "Cash", CARD: "Card", WALLET: "Mobile wallet" };
const money = (n: number) => formatPKR(BigInt(n));
const nameOf = (p: Product) => [p.brand, p.strength, p.form].join(" ");
const available = (p: Product) => p.stockBatchRows.reduce((sum, b) => sum + b.quantity, 0);

export function Pos() {
  const { activeBranch, features } = useSession();
  if (!features["retail.pos"]) return <p>Retail POS is disabled for this pharmacy.</p>;
  return activeBranch ? (
    <Register key={activeBranch.id} branch={activeBranch.name} url={"/pos/" + activeBranch.id} />
  ) : (
    <p>Select an active branch first.</p>
  );
}

function Register({ branch, url }: { branch: string; url: string }) {
  const { can } = useSession();
  const limit = can("sale.discount.above_10") ? 100 : 10;
  const [cart, setCart] = useState<Cart>(empty);
  const [products, setProducts] = useState<Record<string, Product>>({});
  const [revision, refresh] = useState(0);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState("");
  const [forms, setForms] = useState<string[]>([]);
  const [page, setPage] = useState(0);
  const [expanded, expand] = useState(-1);
  const [method, setMethod] = useState("CASH");
  function search(value: string) {
    setQuery(value);
    setPage(0);
  }
  useEffect(() => {
    let live = true;
    request<string[]>(url + "/forms")
      .then((rows) => {
        if (live) setForms(rows);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Could not load categories"));
      });
    return () => {
      live = false;
    };
  }, [url, revision]);
  const [results, setResults] = useState<Product[]>();
  const [held, setHeld] = useState<Held[]>([]);
  const [heldId, setHeldId] = useState<string>();
  const [quote, setQuote] = useState<Quote>();
  const [error, fail] = useState("");
  const [priceError, setPriceError] = useState("");
  const [busy, lock] = useState(false);
  const [paying, pay] = useState(false);
  const [invoice, setInvoice] = useState<Invoice>();
  const [receiptId, openReceipt] = useState<string>();
  const [panel, show] = useState<"customers" | "shift">();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const receipt = params.get("receipt");
    if (receipt) openReceipt(receipt);
    else if (params.get("view") === "receipts") openReceipt("");
  }, []);
  const [customerName, setCustomerName] = useState("");
  const scanner = useRef<HTMLInputElement>(null);
  const requestId = useRef("");
  const shortcuts = useRef<HTMLFieldSetElement>(null);
  useEffect(() => {
    scanner.current?.focus();
    function handle(e: KeyboardEvent) {
      if (document.querySelector("dialog[open]") || !["F2", "F4", "F8"].includes(e.key)) return;
      e.preventDefault();
      if (e.key === "F2") scanner.current?.select();
      else
        shortcuts.current?.querySelector<HTMLButtonElement>('[data-key="' + e.key + '"]')?.click();
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);
  useEffect(() => {
    let live = true;
    request<Held[]>(url + "/held")
      .then((rows) => {
        if (live) setHeld(rows);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Could not load held bills"));
      });
    return () => {
      live = false;
    };
  }, [url, revision]);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        request<Product[]>(
          url +
            "/products?q=" +
            encodeURIComponent(query) +
            "&form=" +
            encodeURIComponent(form) +
            "&page=" +
            page,
        )
          .then((rows) => {
            if (live) setResults(rows);
          })
          .catch((e) => {
            if (live) {
              setResults([]);
              fail(messageOf(e, "Product search failed"));
            }
          }),
      120,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, url, revision, form, page]);
  useEffect(() => {
    if (!cart.items.length) return;
    let live = true;
    const timer = setTimeout(
      () =>
        request<Quote>(url + "/quote", { body: cart })
          .then((q) => {
            if (live) setQuote(q);
          })
          .catch((e) => {
            if (live) setPriceError(messageOf(e, "Could not calculate total"));
          }),
      100,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [cart, url, revision]);
  function update(next: Cart) {
    setCart(next);
    setQuote(undefined);
    setPriceError("");
    fail("");
    setInvoice(undefined);
    requestId.current = "";
  }
  function change(index: number, patch: Partial<Item>) {
    update({
      ...cart,
      items: cart.items.map((row, i) => (i === index ? { ...row, ...patch } : row)),
    });
  }
  function add(p: Product, scanned = false) {
    if (!available(p)) {
      fail("No unexpired stock for " + nameOf(p));
      return;
    }
    setProducts((prev) => ({ ...prev, [p.id]: p }));
    setQuote(undefined);
    setPriceError("");
    fail("");
    setInvoice(undefined);
    requestId.current = "";
    setCart((current) => {
      const existing = current.items.find(
        (i) => i.medicineId === p.id && i.unit === p.unit && !i.batchId && !i.discountBps,
      );
      return {
        ...current,
        items: existing
          ? current.items.map((i) => (i === existing ? { ...i, quantity: i.quantity + 1 } : i))
          : [...current.items, { medicineId: p.id, quantity: 1, unit: p.unit, discountBps: 0 }],
      };
    });
    if (!scanned) {
      search("");
      scanner.current?.focus();
    }
  }
  const scans = useRef(0);
  const [pending, setPending] = useState(0);
  async function scan() {
    const code = scanner.current?.value.trim();
    if (!code) return;
    search("");
    scans.current++;
    setPending(scans.current);
    try {
      const rows = await request<Product[]>(url + "/products?q=" + encodeURIComponent(code));
      if (rows.length === 1) add(rows[0], true);
      else {
        if (!scanner.current?.value) {
          setForm("");
          search(code);
          scanner.current?.select();
        }
        fail(rows.length ? "Choose a matching medicine." : "No matching medicine.");
      }
    } catch (e) {
      fail(messageOf(e, "Barcode search failed"));
    } finally {
      scans.current--;
      setPending(scans.current);
    }
  }
  function clear() {
    expand(-1);
    update(empty);
    setMethod("CASH");
    setForm("");
    setProducts({});
    setHeldId(undefined);
    search("");
    setResults(undefined);
    refresh((v) => v + 1);
    requestAnimationFrame(() => scanner.current?.focus());
  }
  async function hold() {
    lock(true);
    fail("");
    try {
      await request(url + "/hold", { body: { cart, heldId } });
      clear();
      success("Bill held");
    } catch (e) {
      fail(messageOf(e, "Could not hold bill"));
    } finally {
      lock(false);
    }
  }
  async function resume(id: string) {
    lock(true);
    fail("");
    try {
      const saved = await request<{ cart: Cart; products: Product[]; customerName?: string }>(
        url + "/held/" + id,
      );
      if (saved.cart.items.some((i) => !saved.products.some((p) => p.id === i.medicineId)))
        throw Error("A held medicine is unavailable");
      setProducts(Object.fromEntries(saved.products.map((p) => [p.id, p])));
      setHeldId(id);
      update(saved.cart);
      setCustomerName(saved.customerName ?? "");
      success("Bill resumed");
    } catch (e) {
      fail(messageOf(e, "Could not resume bill"));
    } finally {
      lock(false);
    }
  }
  async function checkout(f: FormData) {
    if (!quote || busy) return;
    lock(true);
    fail("");
    try {
      const payments = Object.keys(methods)
        .map((method) => ({ method, amountPaisa: Number(toPaisa(String(f.get(method) || "0"))) }))
        .filter((p) => p.amountPaisa !== 0);
      const paid = payments.reduce((n, p) => n + p.amountPaisa, 0);
      if (
        payments.some((p) => p.amountPaisa < 0) ||
        paid > quote.totalPaisa ||
        (paid < quote.totalPaisa && (!cart.customerId || !f.has("credit")))
      ) {
        fail("Payments must add up to " + money(quote.totalPaisa));
        return;
      }
      requestId.current ||= crypto.randomUUID();
      const sale = await request<Invoice>(url + "/checkout", {
        body: {
          cart,
          heldId,
          version: quote.version,
          payments,
          requestId: requestId.current,
          overrideCredit: f.has("overrideCredit"),
        },
      });
      pay(false);
      clear();
      setInvoice(sale);
      success("Sale saved · " + sale.number);
    } catch (e) {
      fail(messageOf(e, "Checkout failed. Retry this bill."));
    } finally {
      lock(false);
    }
  }

  const columns = "grid grid-cols-[minmax(0,1fr)_94px_minmax(60px,auto)_20px] items-center gap-1";
  const step =
    "grid size-7 shrink-0 place-items-center rounded-lg border border-line-soft bg-white text-base font-semibold text-cobalt-700 hover:bg-cobalt-50 disabled:opacity-40";
  return (
    <fieldset ref={shortcuts} disabled={busy} className="min-w-0 space-y-4 text-sm">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-h1 font-extrabold tracking-tight">Point of sale</h1>
          <span className="border-l border-line-strong pl-3 text-sm text-charcoal-600">
            {branch}
          </span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="mist" size="sm" disabled={!!pending} onClick={() => show("customers")}>
            Customers
          </Button>
          <Button variant="mist" size="sm" disabled={!!pending} onClick={() => show("shift")}>
            Shift
          </Button>
          <Button variant="mist" size="sm" disabled={!!pending} onClick={() => openReceipt("")}>
            Receipts
          </Button>
          <Button
            variant="mist"
            size="sm"
            data-key="F4"
            disabled={!cart.items.length || !!pending}
            onClick={hold}
          >
            Hold · F4
          </Button>
          <select
            className="rounded-lg bg-white px-3 text-xs"
            aria-label="Resume held bill"
            value=""
            disabled={!held.length || !!cart.items.length || !!pending}
            onChange={(e) => void resume(e.target.value)}
          >
            <option disabled value="">
              Held bills ({held.length})
            </option>
            {held.map((h) => (
              <option key={h.id} value={h.id}>
                {h.count} lines · {new Date(h.createdAt).toLocaleString("en-PK")}
              </option>
            ))}
          </select>
        </div>
      </header>
      {panel === "customers" && (
        <Customers
          url={url}
          initial={cart.customerId}
          close={() => show(undefined)}
          choose={(c) => {
            update({ ...cart, customerId: c?.id, buyerType: c?.filerStatus ?? "UNREGISTERED" });
            setCustomerName(c?.name ?? "");
            show(undefined);
          }}
        />
      )}
      {panel === "shift" && <Shifts url={url} close={() => show(undefined)} />}
      {receiptId !== undefined && (
        <Receipts
          url={url}
          initial={receiptId}
          close={() => openReceipt(undefined)}
          onReturn={() => {
            setQuote(undefined);
            setPriceError("");
            refresh((v) => v + 1);
          }}
        />
      )}
      {invoice && (
        <Alert tone="success">
          Invoice {invoice.number} · FY {invoice.fiscalYear} · {money(invoice.totalPaisa)}
          <Button
            variant="ghost"
            className="ml-3"
            leadingIcon={<PrinterIcon />}
            onClick={() => openReceipt(invoice.id)}
          >
            Print receipt
          </Button>
        </Alert>
      )}
      {error && !paying && <Alert tone="danger">{error}</Alert>}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(350px,33%)] lg:grid-rows-[auto_1fr]">
        <div className="min-w-0 space-y-3">
          <div className="flex flex-wrap gap-2">
            {[
              "",
              ...(forms.length
                ? forms
                : ["Tablet", "Capsule", "Syrup", "Liquid", "Ointment", "Cream"]),
            ].map((f) => (
              <button
                key={f}
                aria-pressed={form === f}
                onClick={() => {
                  setForm(f);
                  setPage(0);
                  setResults(undefined);
                  refresh((v) => v + 1);
                }}
                className={
                  "min-h-11 rounded-xl px-3.5 text-sm font-semibold transition-colors sm:min-h-9 " +
                  (form === f
                    ? "bg-cobalt-600 text-white shadow-sm"
                    : "border border-line-soft bg-white text-charcoal-700 hover:border-cobalt-300 hover:bg-cobalt-50")
                }
              >
                {f || "All"}
              </button>
            ))}
            {can("catalog.manage") && (
              <Link
                href="/app/catalog"
                target="_blank"
                title="Open catalog to add medicine"
                aria-label="Add medicine in catalog"
                className="grid size-11 shrink-0 place-items-center rounded-xl bg-[#138348] text-white transition hover:brightness-110 sm:size-9"
              >
                <PlusIcon />
              </Link>
            )}
          </div>
          <div className="flex flex-wrap gap-3">
            <SearchField
              className="flex-[2_1_190px] [--search-height:2.5rem]"
              ref={scanner}
              aria-label="Search items or scan barcode"
              maxLength={120}
              placeholder="Brand, generic, salt/formula or barcode  ·  F2"
              value={query}
              onChange={(e) => {
                search(e.target.value);
                setResults(undefined);
                fail("");
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void scan();
                }
              }}
            />
            {cart.customerId ? (
              <button
                className="flex h-10 min-w-0 flex-[1_1_175px] items-center gap-2 rounded-xl bg-white px-3 text-sm"
                onClick={() => show("customers")}
              >
                <UserIcon />
                <span className="truncate">{customerName}</span>
              </button>
            ) : (
              <label className="relative flex h-10 min-w-0 flex-[1_1_175px]">
                <select
                  aria-label="Buyer type"
                  className="w-full pl-10 text-xs"
                  value={cart.buyerType}
                  onChange={(e) =>
                    e.target.value === "registered"
                      ? show("customers")
                      : update({ ...cart, buyerType: e.target.value })
                  }
                >
                  <option value="UNREGISTERED">Walk-in Customer</option>
                  <option value="registered">Choose registered customer…</option>
                  <option value="FILER">Filer</option>
                  <option value="NON_FILER">Non-filer</option>
                </select>
                <span className="pointer-events-none absolute inset-y-0 left-0 grid w-10 place-items-center text-cobalt-600">
                  <UserIcon />
                </span>
              </label>
            )}
          </div>
        </div>
        <section
          aria-label="Medicines"
          className="surface min-w-0 p-3 lg:col-start-1 lg:row-start-2 lg:min-h-[460px]"
        >
          {pending > 0 && <p role="status">Checking barcode…</p>}
          {!results ? (
            <LoadingSkeleton label="Loading medicines" variant="products" />
          ) : !results.length ? (
            <div className="grid min-h-48 content-center justify-items-center gap-2 text-center md:min-h-96">
              <span className="mb-2 rounded-full bg-cobalt-50 p-4 text-cobalt-700">
                <SearchIcon />
              </span>
              <strong>{query || form ? "No matches found" : "No medicines found"}</strong>
              <p className="text-xs text-charcoal-600">
                {query || form
                  ? "Try another category or search term."
                  : "Medicines from your catalog will appear here."}
              </p>
              {can("catalog.manage") && !query && !form && (
                <Link
                  className="mt-2 font-semibold text-cobalt-700"
                  href="/app/catalog"
                  target="_blank"
                >
                  + Add medicine
                </Link>
              )}
              <button
                className="text-xs underline"
                onClick={() => {
                  setForm("");
                  search("");
                  fail("");
                  refresh((v) => v + 1);
                }}
              >
                Reload catalog
              </button>
            </div>
          ) : (
            <div className="grid max-h-[60dvh] grid-cols-[repeat(auto-fill,minmax(min(144px,100%),1fr))] gap-2.5 overflow-auto p-1 sm:grid-cols-[repeat(auto-fill,minmax(158px,1fr))] lg:max-h-[max(420px,calc(100dvh-320px))]">
              {results.slice(0, 30).map((p) => (
                <button
                  key={p.id}
                  disabled={!available(p)}
                  onClick={() => add(p)}
                  className="pos-product flex min-w-0 flex-col items-start gap-1.5 rounded-xl border border-line-soft bg-white p-3 text-left [overflow-wrap:anywhere] transition enabled:hover:border-cobalt-300 enabled:hover:bg-cobalt-50 enabled:hover:shadow-sm disabled:bg-ivory-100 motion-safe:enabled:hover:-translate-y-0.5"
                >
                  <span className="mb-1 rounded-md bg-cobalt-50 px-2 py-1 text-xs font-semibold text-cobalt-700">
                    {p.form}
                  </span>
                  <strong className="break-words [overflow-wrap:anywhere]">
                    {p.brand} {p.strength}
                  </strong>
                  <span className="text-xs text-charcoal-600">{p.generic}</span>
                  <span
                    className={
                      "mt-auto pt-2 text-xs font-medium " +
                      (available(p) ? "text-green-700" : "text-danger-500")
                    }
                  >
                    {available(p) ? available(p) + " " + p.unit + " left" : "Out of stock"}
                  </span>
                  <span className="flex w-full items-center justify-between gap-1 border-t border-line-soft pt-2 text-sm font-bold tabular-nums">
                    {money(p.pricePaisa)}
                    {available(p) > 0 && (
                      <span className="grid size-6 shrink-0 place-items-center rounded-full bg-cobalt-50 text-cobalt-700">
                        <PlusIcon className="size-4" />
                      </span>
                    )}
                  </span>
                </button>
              ))}
            </div>
          )}
          {results && (page > 0 || results.length > 30) && (
            <div className="mt-3 flex items-center justify-between border-t border-line-soft pt-3 text-sm font-semibold tabular-nums [&>button]:rounded-lg [&>button]:bg-cobalt-50 [&>button]:px-3 [&>button]:py-2 [&>button]:text-cobalt-700 [&>button:disabled]:opacity-40">
              <button
                disabled={!page}
                onClick={() => {
                  setResults(undefined);
                  setPage(page - 1);
                }}
              >
                Previous
              </button>
              Page {page + 1}
              <button
                disabled={results.length <= 30}
                onClick={() => {
                  setResults(undefined);
                  setPage(page + 1);
                }}
              >
                Next
              </button>
            </div>
          )}
        </section>
        <aside className="surface min-w-0 text-small lg:sticky lg:top-24 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-[inherit] border-b border-line-soft bg-cobalt-50 p-4">
            <h2 className="flex items-center gap-2 text-base font-bold">
              <LedgerIcon className="text-cobalt-700" />
              Current sale
              <span className="rounded-md bg-white px-2 text-sm tabular-nums text-cobalt-700">
                {cart.items.length}
              </span>
            </h2>
            <span className="text-xs text-charcoal-600">
              {new Date().toLocaleDateString("en-GB", {
                day: "numeric",
                month: "short",
                year: "numeric",
              })}
            </span>
          </div>
          <div className="p-4">
            <div
              className={
                columns + " border-b border-line-soft pb-3 text-xs font-semibold text-charcoal-600"
              }
            >
              <span>Medicine</span>
              <span className="text-center">Quantity</span>
              <span className="text-right">Total price</span>
            </div>
            {!cart.items.length && (
              <p className="py-10 text-center text-charcoal-600">
                Select a medicine to start a bill.
              </p>
            )}
            {cart.items.map((row, index) => {
              const p = products[row.medicineId];
              const picks = quote?.items.filter((i) => i.index === index);
              return (
                <article
                  className="border-b border-line-soft py-3 last:border-0"
                  key={index + "-" + p.id}
                >
                  <div className={columns}>
                    <button
                      className="text-left font-semibold [overflow-wrap:anywhere]"
                      aria-expanded={expanded === index}
                      onClick={() => expand(expanded === index ? -1 : index)}
                    >
                      {nameOf(p)} ▾
                    </button>
                    <div className="flex items-center">
                      <button
                        aria-label={"Increase " + p.brand}
                        className={step}
                        onClick={() => change(index, { quantity: row.quantity + 1 })}
                      >
                        +
                      </button>
                      <input
                        aria-label={"Quantity " + p.brand}
                        className="w-10 text-center"
                        inputMode="numeric"
                        value={row.quantity || ""}
                        onChange={(e) => {
                          if (/^\d{0,7}$/.test(e.target.value))
                            change(index, { quantity: Number(e.target.value) });
                        }}
                      />
                      <button
                        aria-label={"Decrease " + p.brand}
                        className={step}
                        disabled={row.quantity <= 1}
                        onClick={() => change(index, { quantity: row.quantity - 1 })}
                      >
                        −
                      </button>
                    </div>
                    <span className="max-w-28 break-words text-right tabular-nums">
                      {picks ? money(picks.reduce((n, b) => n + b.lineTotalPaisa, 0)) : "—"}
                    </span>
                    <button
                      aria-label={"Remove " + p.brand}
                      title="Remove medicine"
                      type="button"
                      className="inline-flex size-11 shrink-0 items-center justify-center rounded-md text-danger-500 hover:bg-danger-50"
                      onClick={() => {
                        expand(-1);
                        update({ ...cart, items: cart.items.filter((_, i) => i !== index) });
                      }}
                    >
                      <TrashIcon />
                    </button>
                  </div>
                  {p.controlled && <Badge tone="danger">Controlled</Badge>}{" "}
                  {p.prescriptionRequired && (
                    <Badge tone="warning">Needs doctor prescription</Badge>
                  )}
                  {expanded === index && (
                    <div className="mt-2 space-y-2 rounded-lg bg-mist-50 p-2">
                      <div className="grid gap-2">
                        <label className={labelStyle}>
                          Unit
                          <select
                            className={selectStyle}
                            value={row.unit}
                            onChange={(e) => change(index, { unit: e.target.value })}
                          >
                            {p.units.map((u) => (
                              <option key={u.name} value={u.name}>
                                {u.name} × {u.factor}
                              </option>
                            ))}
                          </select>
                        </label>

                        <label className={labelStyle}>
                          Batch
                          <select
                            className={selectStyle}
                            value={row.batchId ?? ""}
                            onChange={(e) =>
                              change(index, { batchId: e.target.value || undefined })
                            }
                          >
                            <option value="">Auto · FEFO</option>
                            {row.batchId && !p.stockBatchRows.some((b) => b.id === row.batchId) && (
                              <option value={row.batchId}>Unavailable</option>
                            )}
                            {p.stockBatchRows.map((b) => (
                              <option key={b.id} value={b.id}>
                                {b.batchNo} · {b.expiry.slice(0, 10)} · {b.quantity} left
                              </option>
                            ))}
                          </select>
                        </label>
                        <Field
                          label="Discount %"
                          type="number"
                          min={0}
                          max={limit}
                          step="0.01"
                          value={row.discountBps / 100}
                          onChange={(e) =>
                            change(index, { discountBps: Math.round(Number(e.target.value) * 100) })
                          }
                        />
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-small">
                        <span>
                          {formatPKR(
                            BigInt(p.pricePaisa) *
                              BigInt(p.units.find((u) => u.name === row.unit)?.factor ?? 1),
                          )}{" "}
                          / {row.unit}
                        </span>
                        {picks?.map((b) => (
                          <span key={b.batchId}>
                            {b.batchNo} · {b.expiry.slice(0, 10)} · {b.quantity} {p.unit}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
          <h2 className="border-y border-line-soft bg-ivory-100 px-4 py-3 text-base font-bold">
            Payment
          </h2>
          <div className="space-y-3 p-4">
            <label className="flex items-center justify-between">
              Bill discount %
              <input
                type="number"
                className="w-20 rounded-md bg-ivory-100 p-2 text-right"
                min={0}
                max={limit}
                step="0.01"
                value={cart.discountBps / 100}
                onChange={(e) =>
                  update({ ...cart, discountBps: Math.round(Number(e.target.value) * 100) })
                }
              />
            </label>
            {limit === 10 && <p className="text-small">Combined discount limit 10%</p>}
            {priceError && <Alert tone="danger">{priceError}</Alert>}
            <dl className="space-y-2 text-small tabular-nums">
              {Object.entries({
                Subtotal: quote?.subtotalPaisa,
                Discount: quote ? -quote.discountPaisa : undefined,
                Tax: quote?.taxPaisa,
                "Round-off": quote?.roundOffPaisa,
              }).map(([label, n]) => (
                <div key={label} className="flex justify-between gap-2">
                  <dt>{label}</dt>
                  <dd>{n == null ? (cart.items.length ? "—" : money(0)) : money(n)}</dd>
                </div>
              ))}
              <div className="flex flex-wrap justify-between gap-2 rounded-xl bg-cobalt-50 p-3 text-lg font-bold text-cobalt-700 [overflow-wrap:anywhere]">
                <dt>Total</dt>
                <dd>{quote ? money(quote.totalPaisa) : cart.items.length ? "—" : money(0)}</dd>
              </div>
            </dl>

            <label className="flex items-center justify-between">
              Payment type
              <select
                className="rounded-md bg-ivory-100 p-2"
                value={method}
                onChange={(e) => setMethod(e.target.value)}
              >
                {Object.entries(methods).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-[1fr_2fr] gap-3 pt-2 text-sm font-semibold">
              <button
                disabled={!!pending}
                className="rounded-xl border border-line-soft py-3 transition-colors hover:bg-ivory-100"
                onClick={() => {
                  if (!cart.items.length || window.confirm("Clear this bill?")) clear();
                }}
              >
                Reset
              </button>
              <button
                className="rounded-xl bg-[#138348] py-3 text-white transition enabled:hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55 motion-safe:enabled:active:scale-[0.98]"
                data-key="F8"
                disabled={!quote?.totalPaisa || !!pending}
                onClick={() => {
                  fail("");
                  pay(true);
                }}
              >
                Save · F8
              </button>
            </div>
            {!!cart.items.length && (
              <Button
                variant="ghost"
                className="w-full"
                onClick={() => {
                  setQuote(undefined);
                  fail("");
                  setPriceError("");
                  refresh((v) => v + 1);
                }}
              >
                Refresh bill
              </Button>
            )}
          </div>
        </aside>
      </div>
      {paying && quote && (
        <Dialog
          title="Payment"
          submitLabel="Complete sale"
          busy={busy}
          error={error}
          onClose={() => {
            pay(false);
            fail("");
          }}
          onSubmit={checkout}
        >
          <h3 className="text-xl font-bold">Total {money(quote.totalPaisa)}</h3>
          <Tender
            initialMethod={method}
            total={quote.totalPaisa}
            customer={cart.customerId ? customerName : undefined}
            credit={quote.credit}
          />
        </Dialog>
      )}
    </fieldset>
  );
}

function Tender({
  total,
  initialMethod,
  customer,
  credit,
}: {
  total: number;
  initialMethod: string;
  customer?: string;
  credit?: Credit | null;
}) {
  const full = fromPaisa(BigInt(total));
  const [values, set] = useState<Record<string, string>>({
    CASH: "",
    CARD: "",
    WALLET: "",
    [initialMethod]: full,
  });
  const parts = Object.values(values);
  const valid = parts.every((v) => !v || /^\d+(\.\d{1,2})?$/.test(v));
  const remaining = valid
    ? BigInt(total) - parts.reduce((n, v) => n + toPaisa(v || "0"), 0n)
    : null;
  return (
    <>
      <p className="text-small">Choose a payment method or split the total below.</p>
      <div className="flex flex-wrap gap-2">
        {Object.entries(methods).map(([key, label]) => (
          <Button
            key={key}
            size="sm"
            variant={values[key] === full ? "secondary" : "mist"}
            onClick={() => set({ CASH: "", CARD: "", WALLET: "", [key]: full })}
          >
            {label}
          </Button>
        ))}
        {customer && (
          <Button variant="mist" size="sm" onClick={() => set({ CASH: "", CARD: "", WALLET: "" })}>
            Full credit
          </Button>
        )}
      </div>
      {Object.entries(methods).map(([key, label]) => (
        <Field
          key={key}
          label={label + " (Rs)"}
          name={key}
          inputMode="decimal"
          placeholder="0.00"
          pattern="[0-9]+([.][0-9]{1,2})?"
          value={values[key]}
          onChange={(e) => set({ ...values, [key]: e.target.value })}
        />
      ))}
      <p role="status" className="font-semibold">
        {remaining === null
          ? "Enter amounts with at most two decimals"
          : remaining === 0n
            ? "Payment matches bill"
            : "Remaining " + formatPKR(remaining)}
      </p>
      {credit && (credit.reasons.length > 0 || credit.warnings.length > 0) && (
        <div className="space-y-1 text-small">
          {credit.reasons.map((reason) => (
            <p key={reason} className="font-semibold text-danger-500">
              {reason}
            </p>
          ))}
          {credit.warnings.map((warning) => (
            <p key={warning} className="text-warning-500">
              {warning}
            </p>
          ))}
        </div>
      )}
      {customer && remaining !== null && remaining > 0n && (
        <>
          <label className="flex items-center gap-2">
            <input key={String(remaining)} type="checkbox" name="credit" required />
            Charge {formatPKR(remaining)} to {customer}’s account
          </label>
          {credit && (
            <p className="text-small text-charcoal-600">
              Outstanding {formatPKR(BigInt(credit.outstandingPaisa))}
              {credit.availablePaisa !== null
                ? " · Available " + formatPKR(BigInt(credit.availablePaisa))
                : " · No credit limit set"}
              {credit.creditDays !== null ? " · Terms " + credit.creditDays + " days" : ""}
            </p>
          )}
          {credit?.canOverride && credit.reasons.length > 0 && (
            <label className="flex items-center gap-2 text-small font-semibold text-warning-500">
              <input type="checkbox" name="overrideCredit" />
              Authorised override for this credit sale
            </label>
          )}
        </>
      )}
    </>
  );
}
