"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatPKR, wholesalePackKind } from "@pharmix/shared";
import { Alert } from "@/components/ui/alert";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { messageOf, request } from "@/lib/api";
import { Panel } from "../customer/panel";
import { selectStyle } from "../catalog/data";

type Note = { id: string; number: string; amountPaisa: number; refundPaisa: number };
type Claim = {
  id: string;
  status: "PENDING" | "APPROVED" | "SETTLED";
  requestedPaisa: number;
  settledPaisa: number | null;
  settlementReference: string | null;
  supplier: { name: string };
};
type ReturnRow = Note & {
  quantity: number;
  reason: keyof typeof reasons;
  sale: { number: string };
  saleItem: {
    label: string;
    batchNo: string;
    expiry: string;
    unit: string;
    factor: number;
    batch: { item: { grn: { supplier: { name: string } } } | null };
  };
  expiryClaim: Claim | null;
};
type Data = {
  invoices: { id: string; number: string; customer: { name: string } | null }[];
  returns: ReturnRow[];
  canManageClaims: boolean;
};
type Line = {
  id: string;
  label: string;
  batchNo: string;
  expiry: string;
  remaining: number;
  unit: string;
  factor: number;
};
const wholePacks = (line: Line) => Math.floor(line.remaining / line.factor);
const money = (paisa: number) => formatPKR(BigInt(paisa));
const reasons = { EXPIRED: "Expired", DAMAGED: "Damaged", NEAR_EXPIRY: "Near expiry" };

export function WholesaleReturns({
  branchId,
  initialSaleId,
}: {
  branchId: string;
  initialSaleId?: string;
}) {
  const path = "/wholesale/" + branchId;
  const { query, term, search } = useLocalSearch();
  const [data, setData] = useState<Data & { searchTerm: string }>();
  const [selectedId, setSaleId] = useState("");
  const input = query.trim().toLowerCase();
  const matches = data?.searchTerm === input ? data.invoices : undefined;
  const directInvoice =
    input && matches
      ? (matches.find((invoice) => invoice.number.toLowerCase() === input) ??
        (matches.length === 1 ? matches[0] : undefined))
      : undefined;
  const saleId = directInvoice?.id ?? selectedId;
  const [lines, setLines] = useState<Line[]>();
  const [lineId, setLineId] = useState("");
  const [revision, refresh] = useState(0);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Note>();
  const [dialog, setDialog] = useState<{
    row: ReturnRow;
    action: "create" | "approve" | "settle";
  }>();
  const [dialogError, setDialogError] = useState("");
  const requestId = useRef("");

  useEffect(() => {
    let live = true;
    request<Data>(path + "/returns?q=" + encodeURIComponent(term), { timeoutMs: 35000 })
      .then((result) => {
        if (live) setData({ ...result, searchTerm: term });
      })
      .catch((cause) => {
        if (live) fail(messageOf(cause, "Could not load returns"));
      });
    return () => {
      live = false;
    };
  }, [path, term, revision]);

  useEffect(() => {
    if (!saleId) return;
    let live = true;
    request<Line[]>(path + "/returns/" + saleId)
      .then((result) => {
        if (live)
          setLines(
            result.filter((line) => wholesalePackKind(line.unit ?? "") && wholePacks(line) > 0),
          );
      })
      .catch((cause) => {
        if (live) {
          setLines([]);
          fail(messageOf(cause, "Could not load invoice lines"));
        }
      });
    return () => {
      live = false;
    };
  }, [path, saleId, revision]);

  function selectInvoice(id: string) {
    setSaleId(id);
    setLineId("");
    setLines(undefined);
    requestId.current = "";
  }

  useEffect(() => {
    if (initialSaleId) selectInvoice(initialSaleId);
  }, [initialSaleId]);

  async function record(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!line) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    fail("");
    setNote(undefined);
    requestId.current ||= crypto.randomUUID();
    try {
      const result = await request<Note>(path + "/returns", {
        body: {
          requestId: requestId.current,
          saleId,
          saleItemId: lineId,
          quantity: Number(fields.get("quantity")),
          stockUnit: wholesalePackKind(line.unit),
          reason: fields.get("reason"),
          method: fields.get("method"),
        },
      });
      requestId.current = "";
      setNote(result);
      setLineId("");
      refresh((value) => value + 1);
    } catch (cause) {
      fail(messageOf(cause, "Could not save return"));
    } finally {
      setBusy(false);
    }
  }

  async function updateClaim(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!dialog) return;
    const fields = new FormData(event.currentTarget);
    const { row, action } = dialog;
    setBusy(true);
    setDialogError("");
    try {
      await request(path + "/claims", {
        body: {
          action,
          returnId: row.id,
          claimId: row.expiryClaim?.id,
          amount: fields.get("amount") ?? undefined,
          reference: fields.get("reference") ?? undefined,
        },
      });
      setDialog(undefined);
      refresh((value) => value + 1);
    } catch (cause) {
      setDialogError(messageOf(cause, "Could not update claim"));
    } finally {
      setBusy(false);
    }
  }
  const open = (row: ReturnRow, action: "create" | "approve" | "settle") => {
    setDialogError("");
    setDialog({ row, action });
  };
  const line = lines?.find((row) => row.id === lineId);
  const title =
    dialog?.action === "create"
      ? "Create supplier claim"
      : dialog?.action === "approve"
        ? "Approve supplier claim"
        : "Record claim settlement";

  return (
    <div className="space-y-5">
      {error && <Alert tone="danger">{error}</Alert>}
      {note && (
        <Alert tone="success">
          Credit note {note.number} recorded for {money(note.amountPaisa)}. Refund recorded{" "}
          {money(note.refundPaisa)}.
        </Alert>
      )}
      <section className="surface space-y-4 p-4 sm:p-6">
        <h2 className="text-h3 font-bold">Record a wholesale return</h2>
        <p className="text-small text-charcoal-600">
          Returned stock stays out of saleable inventory. Select a paid batch line and enter the
          number of base units returned.
        </p>
        <SearchField
          label="Find invoice number"
          maxLength={100}
          value={query}
          onChange={(event) => {
            const value = event.target.value;
            search(value);
            if (value.trim().toLowerCase() !== input) {
              fail("");
              selectInvoice("");
            }
          }}
        />
        {!data && !error && <LoadingSkeleton label="Loading invoices" variant="form" rows={2} />}
        {data && (
          <form
            onSubmit={record}
            onChange={() => {
              requestId.current = "";
            }}
          >
            <fieldset className="space-y-4" disabled={busy}>
              {directInvoice ? (
                <p role="status" className="text-small font-semibold">
                  {directInvoice.number}
                  {directInvoice.customer && " · " + directInvoice.customer.name}
                </p>
              ) : !matches ? (
                !error && <LoadingSkeleton label="Searching invoices" variant="form" rows={1} />
              ) : matches.length === 0 ? (
                <p role="status">No matching invoice found.</p>
              ) : (
                <label className="block text-small font-semibold">
                  Invoice <RequiredMark />
                  <select
                    className={selectStyle}
                    required
                    value={saleId}
                    onChange={(event) => selectInvoice(event.target.value)}
                  >
                    <option value="">Select invoice</option>
                    {matches.map((invoice) => (
                      <option key={invoice.id} value={invoice.id}>
                        {invoice.number} · {invoice.customer?.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {saleId && lines === undefined && !error && (
                <LoadingSkeleton label="Loading invoice lines" variant="form" rows={2} />
              )}
              {saleId && lines?.length === 0 && <p>No paid units remain to return.</p>}
              {!!lines?.length && (
                <label className="block text-small font-semibold">
                  Batch line <RequiredMark />
                  <select
                    className={selectStyle}
                    required
                    value={lineId}
                    onChange={(event) => setLineId(event.target.value)}
                  >
                    <option value="">Select medicine and batch</option>
                    {lines.map((row) => (
                      <option key={row.id} value={row.id}>
                        {row.label} · Batch {row.batchNo} · {wholePacks(row)}{" "}
                        {wholesalePackKind(row.unit)} available
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {line && (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Field
                      key={line.id}
                      label={
                        wholesalePackKind(line.unit) === "Box"
                          ? "Boxes to return"
                          : "Cartons to return"
                      }
                      type="number"
                      name="quantity"
                      min={1}
                      max={wholePacks(line)}
                      defaultValue={1}
                      required
                    />
                    <label className="block text-small font-semibold">
                      Return reason <RequiredMark />
                      <select className={selectStyle} name="reason" required defaultValue="">
                        <option value="">Select reason</option>
                        {Object.entries(reasons).map(([key, label]) => (
                          <option key={key} value={key}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block text-small font-semibold">
                      Refund method if due
                      <select className={selectStyle} name="method">
                        <option value="CASH">Cash</option>
                        <option value="CARD">Card</option>
                        <option value="WALLET">Wallet</option>
                      </select>
                    </label>
                  </div>
                  <p className="text-small text-charcoal-600">
                    Credit reduces the invoice balance first. Any excess is recorded as a refund
                    using the selected method.
                  </p>
                  <Button type="submit">Issue credit note</Button>
                </>
              )}
            </fieldset>
          </form>
        )}
      </section>
      {data && (
        <section className="surface space-y-4 p-4 sm:p-6">
          <h2 className="text-h3 font-bold">Credit notes and supplier claims</h2>
          <div className="overflow-x-auto rounded-xl border border-line-soft">
            <table className="w-full text-left text-small">
              <thead className="bg-cobalt-50 text-cobalt-700">
                <tr>
                  {["Credit note", "Medicine and batch", "Return", "Supplier claim", "Actions"].map(
                    (label) => (
                      <th key={label} scope="col" className="whitespace-nowrap px-3 py-3">
                        {label}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-line-soft">
                {data.returns.map((row) => {
                  const claim = row.expiryClaim;
                  const supplier =
                    claim?.supplier.name ?? row.saleItem.batch.item?.grn.supplier.name;
                  return (
                    <tr key={row.id}>
                      <th scope="row" className="whitespace-nowrap px-3 py-3">
                        {row.number}
                        <span className="block font-normal">{row.sale.number}</span>
                      </th>
                      <td className="min-w-44 px-3 py-3">
                        {row.saleItem.label}
                        <span className="block text-xs text-charcoal-600">
                          {row.saleItem.batchNo} · Expires {row.saleItem.expiry.slice(0, 10)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {reasons[row.reason]} ·{" "}
                        {wholesalePackKind(row.saleItem.unit ?? "")
                          ? `${Math.floor(row.quantity / row.saleItem.factor)} ${wholesalePackKind(row.saleItem.unit)}${row.quantity % row.saleItem.factor ? " + partial pack" : ""}`
                          : "Historic return"}
                        <span className="block">{money(row.amountPaisa)}</span>
                      </td>
                      <td className="min-w-40 px-3 py-3">
                        {supplier ?? "No supplier receipt"}
                        {claim && (
                          <p className="text-xs">
                            {claim.status} · {money(claim.requestedPaisa)} requested
                          </p>
                        )}
                        {claim?.settledPaisa != null && (
                          <p className="text-xs">
                            {money(claim.settledPaisa)} settled · {claim.settlementReference}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3">
                        {data.canManageClaims && supplier && claim?.status !== "SETTLED" && (
                          <Button
                            size="sm"
                            variant="mist"
                            disabled={busy}
                            onClick={() =>
                              open(
                                row,
                                !claim
                                  ? "create"
                                  : claim.status === "PENDING"
                                    ? "approve"
                                    : "settle",
                              )
                            }
                          >
                            {!claim
                              ? "Create claim"
                              : claim.status === "PENDING"
                                ? "Approve"
                                : "Record settlement"}
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {!data.returns.length && <p className="p-4 text-small">No wholesale returns found.</p>}
          </div>
        </section>
      )}
      {dialog && (
        <Panel title={title} busy={busy} close={() => setDialog(undefined)}>
          <form className="space-y-4" onSubmit={updateClaim}>
            <p className="text-small">
              Credit note {dialog.row.number} · {dialog.row.saleItem.label}
            </p>
            {dialog.action !== "approve" && (
              <Field
                required
                label={dialog.action === "create" ? "Requested amount (Rs)" : "Settled amount (Rs)"}
                name="amount"
                type="number"
                min={dialog.action === "create" ? "0.01" : "0"}
                step="0.01"
                defaultValue={
                  (dialog.row.expiryClaim?.requestedPaisa ?? dialog.row.amountPaisa) / 100
                }
              />
            )}
            {dialog.action === "settle" && (
              <>
                <Field
                  required
                  label="Supplier settlement reference"
                  name="reference"
                  maxLength={120}
                />
                <p className="text-small">
                  Use the supplier credit note or payment reference. This records settlement status.
                </p>
              </>
            )}
            {dialogError && <Alert tone="danger">{dialogError}</Alert>}
            <Button type="submit" disabled={busy}>
              {title}
            </Button>
          </form>
        </Panel>
      )}
    </div>
  );
}
