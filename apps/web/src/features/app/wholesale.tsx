"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  formatPKR,
  fromPaisa,
  roundHalfUpDivide,
  toPaisa,
  isWholesalePack,
  formatWholesaleBoxes,
  wholesaleBoxFactor,
  wholesalePackKind,
  type WholesaleInvoiceDetails,
  type WholesaleInvoiceDocument,
} from "@pharmix/shared";
import { ApiError, request, messageOf } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { EyeIcon, PencilIcon, PrinterIcon, TrashIcon } from "@/components/ui/icons";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { Switch } from "@/components/ui/switch";
import { useSession } from "./session";
import { WholesaleReturns } from "./wholesale-returns";
import { WholesaleInvoicePaper } from "./wholesale-invoice-paper";
import { Panel } from "../customer/panel";
import { selectStyle } from "../catalog/data";
import { success } from "@/lib/notifications";

type Item = {
  medicineId: string;
  unit: string;
  quantity: number;
  manualRate?: string;
  manualDiscount?: string;
  manualBonusPacks?: number;
};
type CustomerRates = {
  discountBps: number;
  rates: { medicineId: string; rate: number; discountBps: number }[];
};
type Medicine = {
  id: string;
  brand: string;
  generic: string;
  formula: string | null;
  strength: string;
  form: string;
  unit: string;
  units: { name: string; factor: number }[];
  availableStock: number;
  stockRate?: { paisa: number; units: number };
};
type Saved = { id: string; number: string; totalPaisa: number; paidPaisa: number; status: string };
type InvoiceAction = "view" | "edit" | "delete" | "print";
const invoiceActions = [
  { action: "view", label: "View", icon: EyeIcon },
  { action: "edit", label: "Edit", icon: PencilIcon },
  { action: "delete", label: "Delete", icon: TrashIcon },
  { action: "print", label: "Print", icon: PrinterIcon },
] as const;
const printDetailFields = [
  ["customerAddress", "Customer address", 400],
  ["sellerLicence", "Seller licence number", 120],
  ["remarks", "Remarks", 400],
] as const;
type Data = {
  customers: { id: string; name: string; phone: string; blocked: boolean }[];
  medicines: Medicine[];
  recent: (Saved & { customer: { name: string } | null; createdAt: string; canDelete: boolean })[];
};
type Quote = {
  document?: WholesaleInvoiceDocument | null;
  version: string | null;
  issues?: { medicineId: string; message: string }[];
  subtotalPaisa: number;
  discountPaisa: number;
  totalPaisa: number;
  lines: {
    medicineId?: string;
    list: string;
    scheme: string | null;
    paidUnits: number;
    bonus: number;
    rate: number;
    packRatePaisa?: number | null;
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

type Preview = { key: string } & ({ quote: Quote } | { error: string });

const money = (paisa: number | bigint) => formatPKR(BigInt(paisa));
const previewDelayMs = 250;
const validQuantity = ({ quantity }: Item) =>
  Number.isInteger(quantity) && quantity >= 1 && quantity <= 100000;
function readMoney(value?: string) {
  return value && /^\d{1,8}(\.\d{1,2})?$/.test(value) ? toPaisa(value) : undefined;
}
function itemIssue(item: Item) {
  if (!validQuantity(item)) return "Enter a whole quantity from 1 to 100,000.";
  if (item.manualRate !== undefined && (readMoney(item.manualRate) ?? 0n) <= 0n) {
    return "Enter a positive rate with up to two decimal places.";
  }
  if (item.manualDiscount !== undefined && readMoney(item.manualDiscount) === undefined) {
    return "Enter a discount in rupees with up to two decimal places.";
  }
  if (
    item.manualBonusPacks !== undefined &&
    (!Number.isInteger(item.manualBonusPacks) ||
      item.manualBonusPacks < 0 ||
      item.manualBonusPacks > 100000)
  ) {
    return "Enter a whole bonus quantity from 0 to 100,000.";
  }
}
const emptyDetails: Omit<WholesaleInvoiceDetails, "warrantyTerms"> = {
  customerAddress: "",
  sellerLicence: "",
  remarks: "",
};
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
  const { can, tenant } = useSession();
  const canManageInvoices = can("customer.manage");
  const path = "/wholesale/" + branchId;
  const [data, setData] = useState<Data>();
  const [customerId, setCustomer] = useState("");
  const [customerPricing, setCustomerPricing] = useState<{ id: string; pricing: CustomerRates }>();
  const [items, setItems] = useState<Item[]>([]);
  const [hasWarranty, setWarranty] = useState(false);
  const [warrantyOverride, setWarrantyOverride] = useState<string>();
  const [preview, setPreview] = useState<Preview>();
  const [quoteRevision, refreshQuote] = useState(0);
  const [saved, setSaved] = useState<Saved>();
  const [invoiceAction, setInvoiceAction] = useState<{ sale: Saved; action: InvoiceAction }>();
  const [details, setDetails] = useState(emptyDetails);
  const [payment, setPayment] = useState<"CREDIT" | "CASH">("CREDIT");
  const [overrideCredit, setOverride] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, refresh] = useState(0);
  const requestId = useRef("");
  const search = useLocalSearch();
  const quotableItems = useMemo(() => items.filter((item) => !itemIssue(item)), [items]);
  const invalidQuantity = quotableItems.length !== items.length;
  const canPreview = Boolean(customerId && quotableItems.length);
  const draftKey = JSON.stringify([customerId, items, quoteRevision]);
  const currentPreview = preview?.key === draftKey ? preview : undefined;
  const quote = currentPreview && "quote" in currentPreview ? currentPreview.quote : undefined;
  const quoteError = currentPreview && "error" in currentPreview ? currentPreview.error : undefined;
  const hasItemIssues = invalidQuantity || Boolean(quote?.issues?.length);
  const linesByMedicine = new Map(
    quote?.lines.map((line, index) => [line.medicineId ?? quotableItems[index]?.medicineId, line]),
  );
  const issuesByMedicine = new Map(
    quote?.issues?.map((issue) => [issue.medicineId, issue.message]),
  );
  const displayedTotals = quote?.lines.length ? quote : undefined;
  const pricing = customerPricing?.id === customerId ? customerPricing.pricing : undefined;
  const customerRates = new Map(pricing?.rates.map((rate) => [rate.medicineId, rate]));
  const invoiceDetails = {
    ...details,
    warrantyTerms: hasWarranty ? (warrantyOverride ?? tenant?.defaultWarrantyTerms ?? "") : "",
  };
  const needsPrintApi =
    quote &&
    !hasItemIssues &&
    !quote.document &&
    (hasWarranty || Object.values(invoiceDetails).some((value) => value.trim()));
  useEffect(() => {
    if (!customerId) return;
    let active = true;
    request<CustomerRates>(`${path}/rates/${customerId}`, { timeoutMs: 30000 }).then(
      (pricing) => {
        if (active) setCustomerPricing({ id: customerId, pricing });
      },
      () => {
        if (active) setCustomerPricing(undefined);
      },
    );
    return () => {
      active = false;
    };
  }, [customerId, path, revision]);

  useEffect(() => {
    let active = true;
    request<Data>(path)
      .then((result) => {
        if (active) {
          setData({
            ...result,
            medicines: result.medicines.map((medicine) => ({
              ...medicine,
              units: medicine.units.filter((unit) => isWholesalePack(unit.name)),
            })),
          });
        }
      })
      .catch((cause) => {
        if (active) setError(messageOf(cause, "Could not load wholesale invoicing"));
      });
    return () => {
      active = false;
    };
  }, [path, revision]);

  useEffect(() => {
    if (!canPreview) return;
    let active = true;
    const timer = setTimeout(() => {
      request<Quote>(path + "/quote", {
        timeoutMs: 30000,
        body: {
          customerId,
          items: quotableItems,
        },
      })
        .then((quote) => {
          if (active) setPreview({ key: draftKey, quote });
        })
        .catch((cause) => {
          if (active) {
            setPreview({
              key: draftKey,
              error: messageOf(cause, "Could not calculate the invoice"),
            });
          }
        });
    }, previewDelayMs);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [canPreview, customerId, draftKey, path, quotableItems]);

  function invalidate() {
    setPreview(undefined);
    setOverride(false);
    setError("");
    setSaved(undefined);
    requestId.current = "";
  }

  function update(next: Item[]) {
    invalidate();
    setItems(next);
  }

  async function save() {
    if (busy || !quote?.version || hasItemIssues || needsPrintApi) return;
    requestId.current ||= crypto.randomUUID();
    setBusy(true);
    setError("");
    try {
      const result = await request<Saved>(path + "/checkout", {
        timeoutMs: 30000,
        body: {
          invoice: { customerId, items: items.map((item) => ({ ...item, warranty: hasWarranty })) },
          version: quote.version,
          requestId: requestId.current,
          payment,
          overrideCredit,
          details: invoiceDetails,
        },
      });
      invalidate();
      setSaved(result);
      setInvoiceAction({ sale: result, action: "print" });
      setItems([]);
      setWarranty(false);
      setWarrantyOverride(undefined);
      setDetails({ ...emptyDetails, sellerLicence: details.sellerLicence });
      refresh((count) => count + 1);
    } catch (cause) {
      setError(messageOf(cause, "Could not save the invoice"));
      if (cause instanceof ApiError && (cause.status === 409 || cause.status === 400)) {
        setOverride(false);
        refreshQuote((revision) => revision + 1);
      }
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
        <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-soft bg-white p-4">
          <p role="status" className="font-semibold">
            Invoice {saved.number} saved · {money(saved.totalPaisa)}
          </p>
          <Button
            variant="mist"
            leadingIcon={<PrinterIcon />}
            onClick={() => setInvoiceAction({ sale: saved, action: "print" })}
          >
            Print invoice
          </Button>
        </section>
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
          <section
            className="flex flex-wrap items-end gap-4"
            aria-label="Invoice customer and warranty"
          >
            <label className="block w-full max-w-lg text-small font-semibold sm:flex-1">
              Customer{" "}
              <span aria-hidden="true" className="text-danger-500">
                *
              </span>
              <select
                className={selectStyle}
                value={customerId}
                onChange={(event) => {
                  setCustomer(event.target.value);
                  setDetails((current) => ({ ...current, customerAddress: "" }));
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
            <section className="flex h-11 items-center rounded-md border border-line-soft px-3">
              <Switch
                label="Invoice warranty"
                checked={hasWarranty}
                onCheckedChange={setWarranty}
              />
            </section>
          </section>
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
                    {matches.map((medicine) => {
                      const unit = medicine.units[0];
                      const available = Math.floor(medicine.availableStock / (unit?.factor ?? 1));
                      const outOfStock = available === 0;
                      const pack = unit && wholesalePackKind(unit.name);
                      const stockLabel = outOfStock
                        ? "Out of stock"
                        : !pack
                          ? "Set up Box or Carton"
                          : `${available.toLocaleString("en-PK")} ${pack === "Box" ? (available === 1 ? "box" : "boxes") : available === 1 ? "carton" : "cartons"} available`;
                      return (
                        <Button
                          key={medicine.id}
                          variant="mist"
                          disabled={items.length >= 50 || !unit || outOfStock}
                          className={
                            outOfStock
                              ? "h-auto min-h-11 justify-between gap-3 border-danger-500 bg-danger-50 py-2 text-left disabled:opacity-100"
                              : "h-auto min-h-11 justify-between gap-3 py-2 text-left"
                          }
                          onClick={() => {
                            if (unit)
                              update([
                                ...items,
                                {
                                  medicineId: medicine.id,
                                  unit: unit.name,
                                  quantity: 1,
                                },
                              ]);
                            search.search("");
                          }}
                        >
                          <strong className="min-w-0 font-semibold">
                            {unit && !outOfStock ? "Add " : ""}
                            {medicineName(medicine)}
                          </strong>
                          <small
                            className={
                              outOfStock
                                ? "shrink-0 text-xs font-semibold text-danger-500"
                                : "shrink-0 text-xs font-semibold text-charcoal-600"
                            }
                          >
                            {stockLabel}
                          </small>
                        </Button>
                      );
                    })}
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
                        "Box / Carton",
                        "Quantity",
                        "Rate per box / carton (Rs)",
                        "Discount (Rs)",
                        "Bonus packs",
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
                      const line = linesByMedicine.get(item.medicineId);
                      const rowIssue = itemIssue(item) ?? issuesByMedicine.get(item.medicineId);
                      const pack = medicine.units.find((unit) => unit.name === item.unit);
                      const boxFactor = wholesaleBoxFactor(medicine.unit, medicine.units);
                      const customerRate = customerRates.get(medicine.id);
                      const stockRate = medicine.stockRate;
                      const estimatedRate =
                        pack &&
                        (customerRate
                          ? BigInt(customerRate.rate) * BigInt(pack.factor)
                          : stockRate && stockRate.paisa > 0 && stockRate.units > 0
                            ? roundHalfUpDivide(
                                BigInt(stockRate.paisa) * BigInt(pack.factor),
                                BigInt(stockRate.units),
                              )
                            : undefined);
                      const quotedRate = line?.packRatePaisa;
                      const rate =
                        quotedRate === null
                          ? undefined
                          : quotedRate === undefined
                            ? estimatedRate
                            : BigInt(quotedRate);
                      const enteredRate =
                        item.manualRate === undefined ? rate : readMoney(item.manualRate);
                      const gross =
                        enteredRate !== undefined && validQuantity(item)
                          ? enteredRate * BigInt(item.quantity)
                          : undefined;
                      const discountBps = Math.max(
                        pricing?.discountBps ?? 0,
                        customerRate?.discountBps ?? 0,
                      );
                      const defaultDiscount = line
                        ? BigInt(line.discount)
                        : gross === undefined
                          ? 0n
                          : roundHalfUpDivide(gross * BigInt(discountBps), 10000n);
                      const discount =
                        item.manualDiscount === undefined
                          ? defaultDiscount
                          : readMoney(item.manualDiscount);
                      const estimatedTotal =
                        !rowIssue &&
                        gross !== undefined &&
                        discount !== undefined &&
                        discount <= gross
                          ? gross - discount
                          : undefined;
                      function edit(changes: Partial<Item>) {
                        update(
                          items.map((row, rowIndex) =>
                            rowIndex === index ? { ...row, ...changes } : row,
                          ),
                        );
                      }
                      return (
                        <tr key={item.medicineId} className={rowIssue ? "bg-danger-50" : undefined}>
                          <th scope="row" className="min-w-40 px-3 py-3">
                            {medicineName(medicine)}
                            {line && (
                              <span className="block text-xs font-normal text-charcoal-600">
                                {[line.list, line.scheme].filter(Boolean).join(" · ")}
                              </span>
                            )}
                            {rowIssue && (
                              <span className="mt-1 block text-xs font-medium text-danger-500">
                                {rowIssue}
                              </span>
                            )}
                          </th>
                          <td className="min-w-36 px-3 py-3">
                            <select
                              aria-label={"Unit for " + medicineName(medicine)}
                              className={selectStyle}
                              value={item.unit}
                              onChange={(event) =>
                                edit({
                                  unit: event.target.value,
                                  manualRate: undefined,
                                  manualBonusPacks: undefined,
                                })
                              }
                            >
                              {medicine.units.map((unit) => (
                                <option key={unit.name} value={unit.name}>
                                  {wholesalePackKind(unit.name)}
                                  {wholesalePackKind(unit.name) === "Carton" &&
                                  boxFactor &&
                                  unit.factor % boxFactor === 0
                                    ? ` × ${unit.factor / boxFactor} boxes`
                                    : ""}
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
                            <input
                              aria-label={`Rate in rupees for ${medicineName(medicine)}`}
                              className="w-28 rounded-lg border border-line-soft p-2 tabular-nums"
                              inputMode="decimal"
                              value={item.manualRate ?? (rate === undefined ? "" : fromPaisa(rate))}
                              placeholder={quotedRate === null ? "Varies by batch" : "Enter rate"}
                              onChange={(event) => edit({ manualRate: event.target.value })}
                              onBlur={() => {
                                if (item.manualRate === "") edit({ manualRate: undefined });
                              }}
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3">
                            <input
                              aria-label={`Line discount in rupees for ${medicineName(medicine)}`}
                              className="w-24 rounded-lg border border-line-soft p-2 tabular-nums"
                              inputMode="decimal"
                              value={item.manualDiscount ?? fromPaisa(defaultDiscount)}
                              onChange={(event) => edit({ manualDiscount: event.target.value })}
                              onBlur={() => {
                                if (item.manualDiscount === "") edit({ manualDiscount: undefined });
                              }}
                            />
                          </td>
                          <td className="px-3 py-3">
                            <input
                              aria-label={`Bonus ${wholesalePackKind(item.unit)?.toLowerCase() === "carton" ? "cartons" : "boxes"} for ${medicineName(medicine)}`}
                              className="w-24 rounded-lg border border-line-soft p-2 tabular-nums"
                              type="number"
                              min={0}
                              max={100000}
                              step={1}
                              value={
                                item.manualBonusPacks ??
                                (pack && line && line.bonus % pack.factor === 0
                                  ? line.bonus / pack.factor
                                  : "")
                              }
                              placeholder={
                                line && pack && line.bonus % pack.factor
                                  ? formatWholesaleBoxes(line.bonus, boxFactor)
                                  : "Auto"
                              }
                              onChange={(event) =>
                                edit({
                                  manualBonusPacks:
                                    event.target.value === ""
                                      ? undefined
                                      : event.target.valueAsNumber,
                                })
                              }
                            />
                          </td>
                          <td className="whitespace-nowrap px-3 py-3 font-semibold">
                            {line ? (
                              money(line.total)
                            ) : estimatedTotal !== undefined ? (
                              <>
                                {money(estimatedTotal)}{" "}
                                <small className="block font-normal text-charcoal-600">
                                  Estimate
                                </small>
                              </>
                            ) : (
                              "—"
                            )}
                          </td>
                          <td className="px-3 py-3">
                            <Button
                              size="sm"
                              variant="ghost"
                              aria-label={"Remove " + medicineName(medicine)}
                              title="Remove medicine"
                              className="size-11 p-0 text-danger-500 hover:bg-danger-50"
                              onClick={() => update(items.filter((_, i) => i !== index))}
                            >
                              <TrashIcon />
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
              <p className="text-small text-charcoal-600">{items.length} / 50 items</p>
            </>
          )}
          {customerId && items.length > 0 && (
            <section
              aria-label="Invoice preview"
              className="space-y-3 rounded-xl border border-line-soft bg-cobalt-50 p-4"
            >
              <h2 className="text-h3 font-bold">Invoice preview</h2>
              <details className="rounded-lg border border-line-soft bg-white p-3">
                <summary className="cursor-pointer text-small font-semibold">
                  Invoice details
                </summary>
                <section className="mt-3 grid gap-3 sm:grid-cols-2" aria-label="Invoice details">
                  {printDetailFields.map(([key, label, maxLength]) => (
                    <Field
                      key={key}
                      label={label}
                      maxLength={maxLength}
                      value={details[key]}
                      onChange={(event) =>
                        setDetails((current) => ({ ...current, [key]: event.target.value }))
                      }
                    />
                  ))}
                  {hasWarranty && (
                    <label className="block text-small font-semibold sm:col-span-2">
                      Warranty terms
                      <textarea
                        className={selectStyle}
                        rows={3}
                        maxLength={1000}
                        value={invoiceDetails.warrantyTerms}
                        onChange={(event) => setWarrantyOverride(event.target.value)}
                      />
                    </label>
                  )}
                </section>
              </details>
              {!hasItemIssues && quote?.document && (
                <WholesaleInvoicePaper
                  invoice={{
                    ...quote.document,
                    details: invoiceDetails,
                    lines: quote.document.lines.map((line) => ({ ...line, warranty: hasWarranty })),
                    paidAtIssuePaisa: payment === "CASH" ? quote.totalPaisa : 0,
                  }}
                />
              )}
              <p role="status" className="text-small text-charcoal-600">
                {canPreview && !quote && !quoteError ? "Calculating invoice…" : null}
              </p>
              {hasItemIssues && (
                <Alert tone="danger">
                  Fix the highlighted items to save this invoice. The amounts shown are for ready
                  items only.
                </Alert>
              )}
              {quoteError && (
                <>
                  <Alert tone="danger">{quoteError}</Alert>
                  <Button
                    variant="mist"
                    size="sm"
                    onClick={() => refreshQuote((revision) => revision + 1)}
                  >
                    Retry calculation
                  </Button>
                </>
              )}
              {needsPrintApi && (
                <Alert tone="danger">
                  The updated API is required to save invoice details and warranty selections.
                </Alert>
              )}
              <dl aria-live="polite" className="grid gap-3 text-small sm:grid-cols-3">
                {[
                  ["Subtotal", displayedTotals?.subtotalPaisa],
                  ["Trade discount", displayedTotals?.discountPaisa],
                  [
                    hasItemIssues ? "Ready items total" : "Total before tax",
                    displayedTotals?.totalPaisa,
                  ],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd className="text-lg font-bold tabular-nums">
                      {value === undefined ? "—" : money(Number(value))}
                    </dd>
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
              {quote?.credit.warnings.map((warning) => (
                <p key={warning}>{warning}</p>
              ))}
              {quote?.credit.blocked && (
                <Alert tone="danger">Unblock this customer before billing.</Alert>
              )}
              {quote && creditWarning && !quote.credit.blocked && (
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
              {quote && creditWarning && quote.canOverride && !quote.credit.blocked && (
                <label className="flex items-center gap-2 text-small">
                  <input
                    type="checkbox"
                    checked={overrideCredit}
                    onChange={(event) => setOverride(event.target.checked)}
                  />
                  Approve credit or licence override
                </label>
              )}
              {quote?.fbrRequired && (
                <Alert tone="danger">This pharmacy requires FBR support before posting.</Alert>
              )}
              <Button
                onClick={() => void save()}
                disabled={
                  !quote?.version ||
                  hasItemIssues ||
                  Boolean(needsPrintApi) ||
                  quote.fbrRequired ||
                  quote.credit.blocked ||
                  Boolean(creditWarning && (!quote.canOverride || !overrideCredit)) ||
                  quote.totalPaisa <= 0
                }
              >
                Save invoice
              </Button>
            </section>
          )}
        </fieldset>
      )}
      {data && (
        <section
          className="surface space-y-4 p-4 sm:p-6"
          aria-labelledby="saved-wholesale-invoices"
        >
          <h2 id="saved-wholesale-invoices" className="text-h3 font-bold">
            Saved invoices
          </h2>
          {data.recent.length ? (
            <ul className="space-y-2">
              {data.recent.map((invoice) => (
                <li
                  className="grid min-w-0 gap-3 rounded-lg border border-line-soft bg-white px-4 py-3 motion-safe:transition-colors hover:border-cobalt-200 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
                  key={invoice.id}
                >
                  <header className="min-w-0">
                    <p className="break-words font-semibold tabular-nums text-charcoal-900">
                      {invoice.number}
                    </p>
                    <p className="break-words text-small text-charcoal-600">
                      {invoice.customer?.name ?? "Customer"} ·{" "}
                      <time dateTime={invoice.createdAt}>
                        {new Date(invoice.createdAt).toLocaleDateString("en-PK")}
                      </time>
                    </p>
                  </header>
                  <section
                    className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:justify-end"
                    aria-label={`Total and actions for ${invoice.number}`}
                  >
                    <p className="flex flex-wrap items-center justify-end gap-2 sm:min-w-36">
                      <strong className="whitespace-nowrap tabular-nums text-charcoal-900">
                        {money(invoice.totalPaisa)}
                      </strong>
                      <Badge tone={invoice.status === "PAID" ? "success" : "warning"}>
                        {invoice.status === "PAID"
                          ? "Paid"
                          : invoice.status === "PARTIAL"
                            ? "Part paid"
                            : "On credit"}
                      </Badge>
                    </p>
                    <section
                      className="flex flex-wrap items-center gap-2"
                      aria-label="Invoice actions"
                    >
                      {invoiceActions.map(({ action, label, icon: Icon }) => {
                        if (!canManageInvoices && (action === "edit" || action === "delete"))
                          return null;
                        const unavailable = action === "delete" && !invoice.canDelete;
                        return (
                          <Button
                            key={action}
                            size="sm"
                            variant="mist"
                            className={`size-11 p-0 focus-visible:ring-2 focus-visible:ring-cobalt-600 motion-safe:active:scale-95 ${action === "delete" ? "text-danger-500 hover:border-danger-500 hover:bg-danger-50" : ""}`}
                            aria-label={`${label} invoice ${invoice.number}`}
                            title={
                              unavailable
                                ? "Delete is unavailable after payment, a return, or FBR posting"
                                : `${label} invoice`
                            }
                            disabled={unavailable}
                            onClick={() => setInvoiceAction({ sale: invoice, action })}
                          >
                            <Icon className="size-10" />
                          </Button>
                        );
                      })}
                    </section>
                  </section>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-small text-charcoal-600">
              Saved wholesale invoices will appear here.
            </p>
          )}
        </section>
      )}
      {invoiceAction && (
        <SavedInvoice
          key={`${invoiceAction.sale.id}:${invoiceAction.action}`}
          path={path}
          {...invoiceAction}
          close={() => setInvoiceAction(undefined)}
          onChanged={() => {
            setSaved(undefined);
            refresh((count) => count + 1);
          }}
        />
      )}
    </div>
  );
}

function SavedInvoice({
  path,
  sale,
  action,
  close,
  onChanged,
}: {
  path: string;
  sale: Saved;
  action: InvoiceAction;
  close: () => void;
  onChanged: () => void;
}) {
  const [invoice, setInvoice] = useState<WholesaleInvoiceDocument>();
  const [error, setError] = useState("");
  const [revision, reload] = useState(0);
  const [busy, setBusy] = useState(false);
  const url = `${path}/invoices/${sale.id}`;

  useEffect(() => {
    if (action === "delete") return;
    let active = true;
    request<WholesaleInvoiceDocument>(url)
      .then((invoice) => {
        if (active) setInvoice(invoice);
      })
      .catch((cause) => {
        if (active) setError(messageOf(cause, "Could not load the invoice"));
      });
    return () => {
      active = false;
    };
  }, [action, url, revision]);

  async function change() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await request(
        url,
        action === "delete"
          ? { method: "DELETE", timeoutMs: 30000 }
          : { method: "PATCH", body: invoice?.details, timeoutMs: 30000 },
      );
      onChanged();
      close();
      success(action === "delete" ? "Invoice deleted" : "Invoice details updated");
    } catch (cause) {
      setError(messageOf(cause, "Could not update the invoice"));
    } finally {
      setBusy(false);
    }
  }

  if (action === "delete")
    return (
      <Panel
        title={`Delete ${sale.number}?`}
        busy={busy}
        close={close}
        footer={
          <section className="flex justify-end gap-2">
            <Button disabled={busy} variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button
              disabled={busy}
              className="bg-none bg-danger-500"
              leadingIcon={<TrashIcon />}
              onClick={() => void change()}
            >
              {busy ? "Deleting…" : "Delete invoice"}
            </Button>
          </section>
        }
      >
        <p>
          This puts the sold stock back into its original batches and reverses{" "}
          {money(sale.totalPaisa)} from the customer balance.
        </p>
        {error && <Alert tone="danger">{error}</Alert>}
      </Panel>
    );

  return (
    <Panel
      title={`${action === "print" ? "Print invoice" : action === "edit" ? "Edit invoice" : "Invoice"} ${sale.number}`}
      close={close}
      busy={busy}
      wide={action !== "edit"}
    >
      {invoice && action === "edit" ? (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            void change();
          }}
        >
          <fieldset disabled={busy} className="space-y-3">
            {printDetailFields.map(([key, label, maxLength]) => (
              <Field
                key={key}
                label={label}
                maxLength={maxLength}
                value={invoice.details[key]}
                onChange={(event) =>
                  setInvoice({
                    ...invoice,
                    details: { ...invoice.details, [key]: event.target.value },
                  })
                }
              />
            ))}
            {invoice.lines.some((line) => line.warranty) && (
              <label className="block text-small font-semibold">
                Warranty terms
                <textarea
                  className={selectStyle}
                  maxLength={1000}
                  rows={3}
                  value={invoice.details.warrantyTerms}
                  onChange={(event) =>
                    setInvoice({
                      ...invoice,
                      details: { ...invoice.details, warrantyTerms: event.target.value },
                    })
                  }
                />
              </label>
            )}
            {error && <Alert tone="danger">{error}</Alert>}
            <section className="flex justify-end">
              <Button type="submit">{busy ? "Saving…" : "Save invoice details"}</Button>
            </section>
          </fieldset>
        </form>
      ) : invoice ? (
        <WholesaleInvoicePaper invoice={invoice} showPrintOptions={action === "print"} />
      ) : error ? (
        <>
          <Alert tone="danger">{error}</Alert>
          <Button
            variant="mist"
            onClick={() => {
              setError("");
              reload((count) => count + 1);
            }}
          >
            Retry
          </Button>
        </>
      ) : (
        <LoadingSkeleton label="Loading invoice" variant="form" rows={5} />
      )}
    </Panel>
  );
}
