import { useState } from "react";
import { formatPKR } from "@pharmix/shared";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { day, type Snapshot } from "./types";

const entryTypes: Record<string, { label: string; tone: BadgeProps["tone"] }> = {
  GRN: { label: "Goods receipt", tone: "cobalt" },
  PURCHASE_CORRECTION: { label: "Stock correction", tone: "warning" },
  PURCHASE_BATCH_REMOVED: { label: "Batch removed", tone: "warning" },
  PURCHASE_VOID: { label: "Receipt removed", tone: "neutral" },
  PAYMENT: { label: "Payment", tone: "success" },
  RETURN: { label: "Purchase return", tone: "warning" },
  OPENING: { label: "Opening balance", tone: "neutral" },
};
const amountCell = "whitespace-nowrap text-right tabular-nums";
const money = (paisa: number) => formatPKR(BigInt(paisa));

export function SupplierLedger({
  entries,
  payments,
  receiptNumbers,
}: {
  entries: Snapshot["ledger"];
  payments: Snapshot["payments"];
  receiptNumbers: ReadonlyMap<string, string>;
}) {
  const [paymentsOnly, setPaymentsOnly] = useState(false);
  const paymentById = new Map(payments.map((payment) => [payment.id, payment]));
  const openingReferences = new Set(
    entries.filter((entry) => entry.type === "OPENING").map((entry) => entry.documentId),
  );
  const rows = paymentsOnly ? entries.filter((entry) => entry.type === "PAYMENT") : entries;

  return (
    <section className="min-w-0 space-y-3" aria-labelledby="supplier-ledger-title">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="supplier-ledger-title" className="text-h3 font-bold">
          Supplier ledger
        </h2>
        <div
          role="group"
          aria-label="Filter ledger entries"
          className="inline-flex rounded-lg bg-ivory-100 p-1"
        >
          {([false, true] as const).map((showPayments) => (
            <Button
              key={String(showPayments)}
              size="sm"
              variant="ghost"
              className="min-h-11 px-3 aria-pressed:bg-white aria-pressed:text-cobalt-700 aria-pressed:shadow-xs"
              aria-pressed={paymentsOnly === showPayments}
              onClick={() => setPaymentsOnly(showPayments)}
            >
              {showPayments ? "Payments only" : "All entries"}
            </Button>
          ))}
        </div>
      </div>
      <div
        role="region"
        aria-label="Supplier ledger entries"
        tabIndex={0}
        className="max-h-[32rem] overflow-auto rounded-lg border border-line-soft"
      >
        <table className="w-full text-left text-small" aria-label="Supplier ledger entries">
          <thead className="sticky top-0 z-10 bg-mist-50 text-charcoal-700">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
              <th scope="col">Date</th>
              <th scope="col">Transaction</th>
              <th scope="col">Reference</th>
              <th scope="col">Method</th>
              <th scope="col" className="text-right">
                Debit
              </th>
              <th scope="col" className="text-right">
                Credit
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft [&_td]:px-4 [&_td]:py-3 [&_th]:px-4 [&_th]:py-3 [&_td]:align-top [&_th]:align-top">
            {rows.map((entry) => {
              const type = entryTypes[entry.type] ?? {
                label: entry.type,
                tone: "neutral" as const,
              };
              const payment =
                entry.type === "PAYMENT" ? paymentById.get(entry.documentId) : undefined;
              const allocations = payment?.paymentAllocationRows ?? [];
              return (
                <tr key={entry.id} className="hover:bg-ivory-100">
                  <td className="whitespace-nowrap tabular-nums">
                    <time dateTime={entry.createdAt}>{day(entry.createdAt)}</time>
                  </td>
                  <th scope="row" className="whitespace-nowrap">
                    <Badge tone={type.tone}>{type.label}</Badge>
                  </th>
                  <td className="min-w-44">
                    {allocations.length ? (
                      <details>
                        <summary className="cursor-pointer font-semibold text-cobalt-700 hover:underline focus-visible:outline-2 focus-visible:outline-cobalt-500">
                          View allocations ({allocations.length})
                        </summary>
                        <dl className="mt-2 divide-y divide-line-soft">
                          {allocations.map((allocation) => (
                            <div
                              key={allocation.documentId}
                              className="flex flex-wrap justify-between gap-x-3 py-1.5"
                            >
                              <dt>
                                {receiptNumbers.get(allocation.documentId) ??
                                  (openingReferences.has(allocation.documentId)
                                    ? "Opening balance"
                                    : "Other document")}
                              </dt>
                              <dd className="whitespace-nowrap font-medium tabular-nums">
                                {money(allocation.amountPaisa)}
                              </dd>
                            </div>
                          ))}
                        </dl>
                      </details>
                    ) : (
                      (receiptNumbers.get(entry.documentId) ?? "—")
                    )}
                  </td>
                  <td className="whitespace-nowrap">{payment?.method ?? "—"}</td>
                  <td className={amountCell}>{money(entry.debitPaisa)}</td>
                  <td className={amountCell}>{money(entry.creditPaisa)}</td>
                </tr>
              );
            })}
            {!rows.length && (
              <tr>
                <td colSpan={6} className="text-center text-charcoal-600">
                  {paymentsOnly
                    ? "No payments recorded for this supplier."
                    : "No ledger entries for this supplier."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}
