"use client";
import { useState, useEffect } from "react";
import { formatPKR } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { Alert } from "@/components/ui/alert";
import { request, messageOf } from "@/lib/api";
import { useSession } from "../app/session";
import { selectStyle, labelStyle } from "../catalog/data";
import { Lines, readLines } from "./lines";
import { orderPdf } from "./pdf";
import { Badge } from "@/components/ui/badge";
import { PurchaseDialog } from "./purchase-dialog";
import { success, confirmArchive } from "@/lib/notifications";
import { Suppliers, SupplierDialog } from "./suppliers";
import { day, due, type Snapshot, type Supplier, type Order } from "./types";

const messages = {
  supplier: "Supplier saved",
  archive: "Supplier archived",
  order: "Purchase order created",
  approve: "Purchase order approved",
  receive: "Stock received",
  return: "Purchase return posted",
  pay: "Payment recorded",
};
const tabs = ["Suppliers", "Orders", "Goods receipts", "Returns", "Payments", "Ledger"] as const;
type Tab = (typeof tabs)[number];
const money = (n: number) => formatPKR(BigInt(n));
export function Purchasing() {
  const { activeBranch } = useSession();
  return activeBranch ? (
    <Workspace key={activeBranch.id} branchId={activeBranch.id} />
  ) : (
    <p>Select an active branch to manage purchasing.</p>
  );
}
function Workspace({ branchId }: { branchId: string }) {
  const { tenant, activeBranch } = useSession();
  const url = "/purchasing/" + branchId;
  const [data, setData] = useState<Snapshot>();
  const [selected, select] = useState("");
  const [tab, setTab] = useState<Tab>("Suppliers");
  const [editing, edit] = useState<Supplier | null>();
  const [order, setOrder] = useState<Order>();
  const [creating, create] = useState(false);
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");

  const [revision, refresh] = useState(0);
  const [file, setFile] = useState<File>();
  useEffect(() => {
    let live = true;
    request<Snapshot>(url)
      .then((result) => {
        if (live) setData(result);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Could not load purchasing"));
      });
    return () => {
      live = false;
    };
  }, [url, revision]);
  function open(next: Tab) {
    setTab(next);
    edit(undefined);
    setOrder(undefined);
    create(false);
    fail("");

    setFile(undefined);
  }
  async function save(action: keyof typeof messages, values: object) {
    if (busy) return;
    lock(true);
    fail("");

    try {
      const result = await request<{ id: string }>(url, {
        body: { action, supplierId: supplier?.id, ...values },
      });
      if (action === "supplier") select(result.id);
      if (action === "archive") select("");
      open(tab);
      success(messages[action]);
      setData(undefined);
      refresh((v) => v + 1);
    } catch (e) {
      fail(messageOf(e, "Could not save"));
    } finally {
      lock(false);
    }
  }
  const supplier = data?.suppliers.find((s) => s.id === selected) ?? data?.suppliers[0];
  const orders = data?.orders.filter((o) => o.supplierId === supplier?.id) ?? [];
  const receipts = data?.receipts.filter((r) => r.supplierId === supplier?.id) ?? [];
  const batches = data?.batches.filter((b) => receipts.some((r) => r.id === b.item.grnId)) ?? [];
  const ledger = data?.ledger.filter((l) => l.partyId === supplier?.id) ?? [];
  const balance = ledger.reduce(
    (n, row) => n + BigInt(row.creditPaisa) - BigInt(row.debitPaisa),
    0n,
  );
  const receive = tab === "Goods receipts";
  async function pdf(po: Order) {
    if (!supplier) return;
    lock(true);
    fail("");
    try {
      setFile(await orderPdf(po, supplier, [tenant?.name, activeBranch?.name].join(" · ")));
      success("Purchase order PDF ready");
    } catch {
      fail("Could not create PDF");
    } finally {
      lock(false);
    }
  }
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1 font-extrabold">Purchasing</h1>
          <p className="text-small text-charcoal-600">
            {activeBranch?.name} · {activeBranch?.code}
          </p>
        </div>
        {data && (
          <Button
            onClick={() => {
              fail("");

              edit(null);
            }}
          >
            Add supplier
          </Button>
        )}
      </header>
      {error && !creating && editing === undefined && <Alert tone="danger">{error}</Alert>}

      {!data ? (
        error ? (
          <Button
            onClick={() => {
              fail("");
              refresh((v) => v + 1);
            }}
          >
            Retry
          </Button>
        ) : (
          <p>Loading purchasing…</p>
        )
      ) : (
        <>
          {supplier && tab !== "Suppliers" && (
            <section className="surface grid items-center gap-5 p-5 sm:grid-cols-3">
              <label className={labelStyle}>
                Supplier
                <select
                  className={selectStyle}
                  value={supplier.id}
                  onChange={(e) => {
                    select(e.target.value);
                    open(tab);
                  }}
                >
                  {data.suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <div>
                <p className="eyebrow">Branch balance</p>
                <p className="mt-1 text-xl font-bold">{formatPKR(balance)}</p>
              </div>
              <div>
                <p className="eyebrow">Open receipts</p>
                <p className="mt-1 text-xl font-bold">
                  {receipts.filter((r) => due(r) > 0).length}
                </p>
              </div>
            </section>
          )}
          <nav className="flex flex-wrap gap-1" aria-label="Purchasing">
            {tabs.map((name) => (
              <Button
                key={name}
                size="sm"
                disabled={!supplier && name !== "Suppliers"}
                aria-pressed={name === tab}
                variant={name === tab ? "secondary" : "ghost"}
                onClick={() => open(name)}
              >
                {name}
              </Button>
            ))}
          </nav>
          <section className="surface space-y-5 p-5 sm:p-6">
            {tab === "Suppliers" && (
              <Suppliers
                data={data}
                onEdit={(s) => {
                  fail("");

                  edit(s);
                }}
                onArchive={async (s) => {
                  if (await confirmArchive(s.name)) void save("archive", { supplierId: s.id });
                }}
                onLedger={(id) => {
                  select(id);
                  open("Ledger");
                }}
              />
            )}
            {supplier && (receive || tab === "Orders") && (
              <>
                <Button
                  onClick={() => {
                    fail("");
                    create(true);
                  }}
                >
                  {receive ? "Receive without order" : "New purchase order"}
                </Button>
                {receive && (
                  <p className="text-small">
                    To receive an approved purchase order, select Receive in Orders.
                  </p>
                )}
                {file && (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      variant="mist"
                      onClick={() => {
                        const link = document.createElement("a");
                        link.href = URL.createObjectURL(file);
                        link.download = file.name;
                        link.click();
                        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
                      }}
                    >
                      Download {file.name}
                    </Button>
                    {navigator.canShare?.({ files: [file] }) && (
                      <Button
                        onClick={() =>
                          navigator.share({ files: [file] }).catch((e) => {
                            if (e.name !== "AbortError") fail("Unable to share PDF");
                          })
                        }
                      >
                        Share PDF
                      </Button>
                    )}
                  </div>
                )}
                {!receive && !orders.length && <p>No orders yet.</p>}
                {!receive &&
                  orders.map((po) => (
                    <article key={po.id} className="space-y-3 border-t border-line-soft pt-4">
                      <h3 className="font-bold">
                        {po.number}{" "}
                        <Badge
                          tone={
                            po.status === "DRAFT"
                              ? "warning"
                              : po.status === "APPROVED"
                                ? "cobalt"
                                : "success"
                          }
                        >
                          {po.status}
                        </Badge>
                      </h3>
                      <p className="text-small">
                        {day(po.createdAt)} · FY {po.fiscalYear}
                      </p>
                      {po.purchaseOrderItemRows.map((l, i) => (
                        <p key={i}>
                          {l.label} · {l.packs} packs of {l.packSize} at {money(l.packCostPaisa)}
                        </p>
                      ))}
                      {po.status === "DRAFT" ? (
                        <Button onClick={() => save("approve", { orderId: po.id })}>Approve</Button>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button variant="mist" onClick={() => pdf(po)}>
                            Prepare PDF
                          </Button>
                          {po.status === "APPROVED" && (
                            <Button
                              onClick={() => {
                                open("Goods receipts");
                                setOrder(po);
                                create(true);
                              }}
                            >
                              Receive
                            </Button>
                          )}
                        </div>
                      )}
                    </article>
                  ))}
                {receive && !receipts.length && <p>No receipts yet.</p>}
                {receive &&
                  receipts.map((r) => (
                    <article key={r.id} className="space-y-2 border-t border-line-soft pt-4">
                      <h3 className="font-bold">
                        {r.number}{" "}
                        <Badge
                          tone={
                            r.status === "PAID"
                              ? "success"
                              : r.status === "PARTIAL"
                                ? "warning"
                                : "danger"
                          }
                        >
                          {r.status}
                        </Badge>
                      </h3>
                      <p>
                        {day(r.createdAt)} · Total {money(r.totalPaisa)} · Paid {money(r.paidPaisa)}{" "}
                        · Returned {money(r.returnedPaisa)} · Due {money(due(r))}
                      </p>
                      {batches
                        .filter((b) => b.item.grnId === r.id)
                        .map((b) => (
                          <p key={b.id} className="text-small">
                            {b.medicine.brand} {b.medicine.strength} · Batch {b.batchNo} · Exp{" "}
                            {day(b.expiry)} · {b.item.packs} + {b.item.bonus} bonus packs ×{" "}
                            {b.packSize} · Stock {b.quantity} {b.medicine.unit} · Cost{" "}
                            {money(b.packCostPaisa)} · MRP {money(b.mrpPaisa)} · TP{" "}
                            {money(b.tpPaisa)}
                          </p>
                        ))}
                    </article>
                  ))}
              </>
            )}

            {tab === "Payments" && (
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void save("pay", {
                    amountPaisa: f.get("amount"),
                    method: f.get("method"),
                    grnId: f.get("grn") || undefined,
                  });
                }}
              >
                <label className={labelStyle}>
                  Apply payment
                  <select name="grn" className={selectStyle}>
                    <option value="">Opening balance, then oldest receipts</option>
                    {receipts
                      .filter((r) => due(r) > 0)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.number} · {day(r.createdAt)} · {money(due(r))}
                        </option>
                      ))}
                  </select>
                </label>
                <label className={labelStyle}>
                  Method
                  <select className={selectStyle} name="method">
                    {["Cash", "Bank", "Cheque"].map((m) => (
                      <option key={m}>{m}</option>
                    ))}
                  </select>
                </label>
                <Field name="amount" label="Payment (Rs)" required inputMode="decimal" />
                <div className="self-end">
                  <Button type="submit" disabled={!receipts.some((r) => due(r) > 0)}>
                    Record payment
                  </Button>
                </div>
              </form>
            )}
            {tab === "Returns" && (
              <form
                className="grid gap-4 sm:grid-cols-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  void save("return", {
                    quantity: Number(f.get("quantity")),
                    batchId: f.get("batch"),
                    reason: f.get("reason"),
                  });
                }}
              >
                <label className={labelStyle}>
                  Batch <RequiredMark />
                  <select name="batch" required className={selectStyle}>
                    <option value="">Select stock</option>
                    {batches
                      .filter((b) => b.quantity > 0)
                      .map((b) => (
                        <option key={b.id} value={b.id}>
                          {receipts.find((r) => r.id === b.item.grnId)?.number} · {b.medicine.brand}{" "}
                          {b.medicine.strength} · {b.batchNo} · {b.quantity} {b.medicine.unit}
                        </option>
                      ))}
                  </select>
                </label>
                <Field
                  label="Smallest units to return"
                  name="quantity"
                  required
                  type="number"
                  min={1}
                />
                <Field label="Reason" name="reason" required maxLength={150} />
                <div className="self-end">
                  <Button type="submit">Post return</Button>
                </div>
                <p className="text-small sm:col-span-2">
                  Returns credit paid units first. Bonus units have no refund value.
                </p>
              </form>
            )}
            {tab === "Ledger" && (
              <>
                <h2 className="text-h3 font-bold">Outstanding by receipt age</h2>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {["0–29 days", "30–59 days", "60–89 days", "90+ days"].map((label, i) => (
                    <div key={label} className="rounded-md bg-ivory-100 p-3">
                      <p className="text-small">{label}</p>
                      <strong>
                        {formatPKR(
                          receipts.reduce(
                            (total, r) =>
                              Math.min(
                                3,
                                Math.floor((Date.now() - Date.parse(r.createdAt)) / 2592000000),
                              ) === i
                                ? total + BigInt(due(r))
                                : total,
                            0n,
                          ),
                        )}
                      </strong>
                    </div>
                  ))}
                </div>
                {!ledger.length && <p>No ledger entries yet.</p>}
                {ledger.map((l) => {
                  const payment = data.payments.find((p) => p.id === l.documentId);
                  return (
                    <article key={l.id} className="border-t border-line-soft pt-3">
                      <p className="font-semibold">
                        {day(l.createdAt)} · {l.type}{" "}
                        {receipts.find((r) => r.id === l.documentId)?.number} {payment?.method}
                      </p>
                      <p>
                        Debit {money(l.debitPaisa)} · Credit {money(l.creditPaisa)}
                      </p>
                      {payment?.paymentAllocationRows.map((a) => (
                        <p className="text-small" key={a.documentId}>
                          {receipts.find((r) => r.id === a.documentId)?.number} ·{" "}
                          {money(a.amountPaisa)}
                        </p>
                      ))}
                    </article>
                  );
                })}
              </>
            )}
          </section>
        </>
      )}
      {creating && supplier && (
        <PurchaseDialog
          wide
          title={receive ? "Receive stock " + (order?.number ?? "") : "New purchase order"}
          submitLabel={receive ? "Post GRN" : "Create order"}
          busy={busy}
          error={error}
          onClose={() => open(tab)}
          onSubmit={(f) =>
            void save(receive ? "receive" : "order", {
              orderId: order?.id,
              lines: readLines(f, receive),
            })
          }
        >
          <p className="text-small text-charcoal-600">
            {supplier.name} · {activeBranch?.name}
          </p>
          <Lines order={order} receive={receive} />
        </PurchaseDialog>
      )}
      {editing !== undefined && (
        <SupplierDialog
          editing={editing}
          busy={busy}
          error={error}
          onClose={() => {
            edit(undefined);
            fail("");
          }}
          onSave={(values) => void save("supplier", values)}
        />
      )}
    </fieldset>
  );
}
