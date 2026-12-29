"use client";
import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { formatPKR } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { EyeIcon, PrinterIcon } from "@/components/ui/icons";
import { Alert } from "@/components/ui/alert";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { request, messageOf } from "@/lib/api";
import { useSession } from "../app/session";
import { selectStyle, labelStyle } from "../catalog/data";
import { Lines, readLines } from "./lines";
import { orderPdf } from "./pdf";
import { Badge } from "@/components/ui/badge";
import { PurchaseDialog } from "./purchase-dialog";
import { success, confirmArchive } from "@/lib/notifications";
import { Suppliers, SupplierDialog } from "./suppliers";
import { SupplierLedger } from "./ledger";
import { ChequeTable, PaymentForm, chequeStatus, usePaymentDay } from "./payments";
import { GoodsReceiptsTable, OrderItemsTable, ReturnStockForm } from "./stock-tables";
import { StockPurchaseReport } from "./stock-purchase-report";
import {
  day,
  due,
  type Batch,
  type Snapshot,
  type Supplier,
  type Order,
  type Receipt,
} from "./types";

const messages = {
  supplier: "Supplier saved",
  archive: "Supplier archived",
  order: "Purchase order created",
  approve: "Purchase order approved",
  receive: "Stock received",
  return: "Purchase return posted",
  pay: "Payment recorded",
  clearCheque: "Cheque marked as cleared",
  correctStock: "Stock entry updated",
  removeBatch: "Batch removed and supplier balance updated",
  voidReceipt: "Receipt removed and stock reversed",
};
const tabs = ["New Purchase", "Suppliers", "Returns", "Payments"] as const;
type Tab = (typeof tabs)[number] | "Ledger" | "Goods receipts";
export function Purchasing({
  initialTab = "New Purchase",
  onlyTab,
  initialSupplierId = "",
}: {
  initialTab?: Tab;
  onlyTab?: boolean;
  initialSupplierId?: string;
} = {}) {
  const { activeBranch } = useSession();
  return activeBranch ? (
    <Workspace
      key={activeBranch.id + ":" + initialTab + ":" + initialSupplierId}
      branchId={activeBranch.id}
      initialTab={initialTab}
      onlyTab={onlyTab}
      initialSupplierId={initialSupplierId}
    />
  ) : (
    <p>Select an active branch to manage purchasing.</p>
  );
}
function Workspace({
  branchId,
  initialTab,
  onlyTab,
  initialSupplierId,
}: {
  branchId: string;
  initialTab: Tab;
  onlyTab?: boolean;
  initialSupplierId: string;
}) {
  const router = useRouter();
  const { tenant, activeBranch } = useSession();
  const wholesale = tenant?.businessType === "WHOLESALE";
  const url = "/purchasing/" + branchId;
  const today = usePaymentDay();
  const [data, setData] = useState<Snapshot>();
  const [selected, select] = useState(initialSupplierId);
  const [tab, setTab] = useState<Tab>(initialTab);
  const [showPurchaseReport, setShowPurchaseReport] = useState(false);
  const [editing, edit] = useState<Supplier | null>();
  const [order, setOrder] = useState<Order>();
  const [creating, create] = useState(false);
  const [correction, setCorrection] = useState<
    | { action: "correctStock" | "removeBatch"; batch: Batch }
    | { action: "voidReceipt"; receipt: Receipt }
  >();
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");

  const [revision, refresh] = useState(0);
  const [file, setFile] = useState<File>();
  useEffect(() => {
    let live = true;
    request<Snapshot>(url, { timeoutMs: 20000 })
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
    if (!onlyTab) setTab(next);
    edit(undefined);
    setOrder(undefined);
    create(false);
    setCorrection(undefined);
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
        timeoutMs:
          action === "receive" ||
          action === "correctStock" ||
          action === "removeBatch" ||
          action === "voidReceipt"
            ? 30000
            : undefined,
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
  const receiptNumbers = new Map(receipts.map((receipt) => [receipt.id, receipt.number]));
  const activeReceipts = receipts.filter((receipt) => receipt.status !== "VOID");
  const activeReceiptIds = new Set(activeReceipts.map((receipt) => receipt.id));
  const batches =
    data?.batches.filter(
      (batch) => batch.item.packs > 0 && activeReceiptIds.has(batch.item.grnId),
    ) ?? [];
  const batchesByReceipt = new Map<string, Batch[]>();
  if (tab === "Goods receipts") {
    for (const batch of batches) {
      const receiptBatches = batchesByReceipt.get(batch.item.grnId);
      if (receiptBatches) receiptBatches.push(batch);
      else batchesByReceipt.set(batch.item.grnId, [batch]);
    }
  }
  const ledger = data?.ledger.filter((l) => l.partyId === supplier?.id) ?? [];
  const balance = ledger.reduce(
    (n, row) => n + BigInt(row.creditPaisa) - BigInt(row.debitPaisa),
    0n,
  );
  const cheques = (data?.payments ?? [])
    .filter((payment) => payment.method === "Cheque")
    .sort(
      (a, b) =>
        Number(Boolean(a.chequeClearedAt)) - Number(Boolean(b.chequeClearedAt)) ||
        (a.chequeEncashDate ?? "9999").localeCompare(b.chequeEncashDate ?? "9999"),
    );
  const dueCheques = cheques.filter(
    (payment) => chequeStatus(payment, today) === "Due today",
  ).length;
  const overdueCheques = cheques.filter(
    (payment) => chequeStatus(payment, today) === "Overdue",
  ).length;
  const receive = tab === "Goods receipts";
  async function pdf(po: Order) {
    if (!supplier) return;
    lock(true);
    fail("");
    try {
      setFile(
        await orderPdf(po, supplier, [tenant?.name, activeBranch?.name].join(" · "), wholesale),
      );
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
          <h1 className="text-h1 font-extrabold">
            {onlyTab && tab === "Ledger"
              ? "Ledger"
              : onlyTab && tab === "Goods receipts"
                ? "Stocks"
                : "Purchasing"}
          </h1>
          <p className="text-small text-charcoal-600">
            {activeBranch?.name} · {activeBranch?.code}
          </p>
        </div>
        {data && !onlyTab && (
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
      {error && !creating && !correction && editing === undefined && (
        <Alert tone="danger">{error}</Alert>
      )}
      {dueCheques + overdueCheques > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line-soft bg-warning-50 px-4 py-3">
          <p role="status" className="text-small text-charcoal-900">
            <strong>Cheque reminders</strong> · {dueCheques} due today · {overdueCheques} overdue
          </p>
          {!onlyTab && tab !== "Payments" && (
            <Button
              variant="mist"
              size="sm"
              leadingIcon={<EyeIcon />}
              onClick={() => open("Payments")}
            >
              View cheques
            </Button>
          )}
        </div>
      )}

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
          <LoadingSkeleton label="Loading purchasing" columns={6} />
        )
      ) : (
        <>
          {onlyTab && initialTab === "Goods receipts" && (
            <nav aria-label="Stocks" className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant={showPurchaseReport ? "ghost" : "secondary"}
                aria-pressed={!showPurchaseReport}
                onClick={() => setShowPurchaseReport(false)}
              >
                Goods receipts
              </Button>
              <Button
                size="sm"
                variant={showPurchaseReport ? "secondary" : "ghost"}
                aria-pressed={showPurchaseReport}
                onClick={() => setShowPurchaseReport(true)}
              >
                Purchase history &amp; summary
              </Button>
            </nav>
          )}
          {showPurchaseReport && (
            <StockPurchaseReport
              data={data}
              currentMonth={today.slice(0, 7)}
              branchName={activeBranch?.name ?? ""}
              wholesale={wholesale}
            />
          )}
          {supplier && tab !== "Suppliers" && !showPurchaseReport && (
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
          {!onlyTab && (
            <nav className="flex flex-wrap gap-1" aria-label="Purchasing">
              {tabs.map((name) => (
                <Button
                  key={name}
                  size="sm"
                  disabled={!supplier && name !== "New Purchase" && name !== "Suppliers"}
                  aria-pressed={name === tab}
                  variant={name === tab ? "secondary" : "ghost"}
                  onClick={() => open(name)}
                >
                  {name}
                </Button>
              ))}
            </nav>
          )}
          <section hidden={showPurchaseReport} className="surface min-w-0 space-y-5 p-5 sm:p-6">
            {tab === "New Purchase" && !supplier && (
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-small">Add a supplier to create a purchase order.</p>
                <Button onClick={() => open("Suppliers")}>Go to Suppliers</Button>
              </div>
            )}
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
                  router.push(`/app/ledger?supplier=${encodeURIComponent(id)}`);
                }}
              />
            )}
            {supplier && (receive || tab === "New Purchase") && (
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
                    To receive an approved purchase order, select Receive in New Purchase.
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
                      <OrderItemsTable order={po} wholesale={wholesale} />
                      {po.status === "DRAFT" ? (
                        <Button onClick={() => save("approve", { orderId: po.id })}>Approve</Button>
                      ) : (
                        <div className="flex flex-wrap gap-2">
                          <Button
                            variant="mist"
                            leadingIcon={<PrinterIcon />}
                            onClick={() => pdf(po)}
                          >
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
                {receive && (
                  <GoodsReceiptsTable
                    key={supplier.id}
                    receipts={activeReceipts}
                    batchesByReceipt={batchesByReceipt}
                    wholesale={wholesale}
                    onEdit={(batch) => {
                      fail("");
                      setCorrection({ action: "correctStock", batch });
                    }}
                    onRemove={(batch) => {
                      fail("");
                      setCorrection({ action: "removeBatch", batch });
                    }}
                    onVoid={(receipt) => {
                      fail("");
                      setCorrection({ action: "voidReceipt", receipt });
                    }}
                  />
                )}
              </>
            )}

            {tab === "Payments" && (
              <>
                {supplier && (
                  <PaymentForm
                    key={supplier.id}
                    receipts={receipts}
                    canPay={balance > 0n || receipts.some((receipt) => due(receipt) > 0)}
                    save={(values) => void save("pay", values)}
                  />
                )}
                <ChequeTable
                  payments={cheques}
                  suppliers={data.suppliers}
                  today={today}
                  clear={(paymentId) => void save("clearCheque", { paymentId })}
                />
              </>
            )}
            {tab === "Returns" && supplier && (
              <ReturnStockForm
                key={supplier.id}
                batches={batches}
                receiptNumbers={receiptNumbers}
                wholesale={wholesale}
                onSubmit={(values) => void save("return", values)}
              />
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
                <SupplierLedger
                  key={supplier?.id}
                  entries={ledger}
                  payments={data.payments}
                  receiptNumbers={receiptNumbers}
                />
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
          <Lines order={order} receive={receive} wholesale={wholesale} />
        </PurchaseDialog>
      )}
      {correction &&
        supplier &&
        (correction.action === "correctStock" ? (
          <PurchaseDialog
            wide
            title={`Edit batch ${correction.batch.batchNo}`}
            submitLabel="Save changes"
            busy={busy}
            error={error}
            onClose={() => open(tab)}
            onSubmit={(form) =>
              void save("correctStock", {
                batchId: correction.batch.id,
                line: readLines(form, true)[0],
              })
            }
          >
            <Lines batch={correction.batch} receive wholesale={wholesale} />
          </PurchaseDialog>
        ) : correction.action === "removeBatch" ? (
          <PurchaseDialog
            title={`Remove batch ${correction.batch.batchNo}?`}
            submitLabel="Remove batch"
            destructive
            busy={busy}
            error={error}
            onClose={() => open(tab)}
            onSubmit={() => void save("removeBatch", { batchId: correction.batch.id })}
          >
            <p>
              This removes the batch from available stock and deducts its cost from the supplier
              balance. Removing the last batch also removes the receipt from the stock list.
            </p>
          </PurchaseDialog>
        ) : (
          "receipt" in correction && (
            <PurchaseDialog
              title={`Remove ${correction.receipt.number}?`}
              submitLabel="Remove receipt"
              destructive
              busy={busy}
              error={error}
              onClose={() => open(tab)}
              onSubmit={() => void save("voidReceipt", { grnId: correction.receipt.id })}
            >
              <p>
                This removes every batch on this receipt from available stock and reverses the
                supplier balance.
              </p>
              {correction.receipt.orderId && (
                <p>The linked purchase order will reopen for receiving.</p>
              )}
            </PurchaseDialog>
          )
        ))}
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
