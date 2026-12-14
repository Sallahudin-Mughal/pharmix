import { useEffect, useState } from "react";
import { formatPKR } from "@pharmix/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { labelStyle, selectStyle } from "../catalog/data";
import { day, due, type Receipt, type Snapshot, type Supplier } from "./types";

type Payment = Snapshot["payments"][number];
const paymentDay = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Karachi" });
const money = (paisa: number) => formatPKR(BigInt(paisa));

export function usePaymentDay() {
  const [today, setToday] = useState(() => paymentDay.format(new Date()));
  useEffect(() => {
    const update = () => setToday(paymentDay.format(new Date()));
    const timer = window.setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  return today;
}

export function chequeStatus(payment: Payment, today: string) {
  if (payment.chequeClearedAt) return "Cleared";
  if (!payment.chequeEncashDate) return "Dates unavailable";
  const encashment = day(payment.chequeEncashDate);
  if (encashment < today) return "Overdue";
  return encashment === today ? "Due today" : "Scheduled";
}

export function PaymentForm({
  receipts,
  canPay,
  save,
}: {
  receipts: Receipt[];
  canPay: boolean;
  save: (payment: object) => void;
}) {
  const [method, setMethod] = useState("Cash");
  const [chequeDate, setChequeDate] = useState("");
  return (
    <form
      className="grid gap-4 sm:grid-cols-2"
      onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        save({
          amountPaisa: data.get("amount"),
          method,
          grnId: data.get("grn") || undefined,
          ...(method === "Cheque" && {
            chequeDate: data.get("chequeDate"),
            chequeEncashDate: data.get("chequeEncashDate"),
          }),
        });
      }}
    >
      <label className={labelStyle}>
        Apply payment
        <select name="grn" className={selectStyle}>
          <option value="">Opening balance, then oldest receipts</option>
          {receipts
            .filter((receipt) => due(receipt) > 0)
            .map((receipt) => (
              <option key={receipt.id} value={receipt.id}>
                {receipt.number} · {day(receipt.createdAt)} · {money(due(receipt))}
              </option>
            ))}
        </select>
      </label>
      <label className={labelStyle}>
        Method <RequiredMark />
        <select
          className={selectStyle}
          name="method"
          required
          value={method}
          onChange={(event) => setMethod(event.target.value)}
        >
          <option>Cash</option>
          <option>Bank</option>
          <option>Cheque</option>
        </select>
      </label>
      <Field name="amount" label="Payment (Rs)" required inputMode="decimal" />
      {method === "Cheque" && (
        <fieldset className="grid min-w-0 gap-4 rounded-lg border border-line-soft bg-ivory-100 p-4 sm:col-span-2 sm:grid-cols-2">
          <legend className="px-2 font-semibold">Cheque dates</legend>
          <Field
            name="chequeDate"
            label="Cheque date"
            type="date"
            required
            value={chequeDate}
            onChange={(event) => setChequeDate(event.target.value)}
          />
          <Field
            name="chequeEncashDate"
            label="Encashment date"
            type="date"
            min={chequeDate || undefined}
            required
            hint="Purchasing shows a reminder on this date."
          />
        </fieldset>
      )}
      <div className="self-end">
        <Button type="submit" disabled={!canPay}>
          Record payment
        </Button>
      </div>
    </form>
  );
}

export function ChequeTable({
  payments,
  suppliers,
  today,
  clear,
}: {
  payments: Payment[];
  suppliers: Supplier[];
  today: string;
  clear: (paymentId: string) => void;
}) {
  if (!payments.length) return null;
  const names = new Map(suppliers.map((supplier) => [supplier.id, supplier.name]));
  return (
    <section
      className="space-y-3 border-t border-line-soft pt-5"
      aria-labelledby="cheque-table-title"
    >
      <h2 id="cheque-table-title" className="text-h3 font-bold">
        Branch cheque payments
      </h2>
      <div
        role="region"
        aria-label="Branch cheque payments"
        tabIndex={0}
        className="max-h-96 overflow-auto rounded-lg border border-line-soft"
      >
        <table aria-label="Branch cheque payments" className="w-full text-left text-small">
          <thead className="sticky top-0 bg-mist-50 text-charcoal-700">
            <tr className="[&>th]:whitespace-nowrap [&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold">
              {["Supplier", "Amount", "Cheque date", "Encashment date", "Status", "Action"].map(
                (label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft [&_td]:whitespace-nowrap [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-3">
            {payments.map((payment) => {
              const status = chequeStatus(payment, today);
              const supplier = names.get(payment.partyId) ?? "Supplier unavailable";
              return (
                <tr key={payment.id} className="hover:bg-ivory-100">
                  <th scope="row" className="min-w-36 font-semibold">
                    {supplier}
                  </th>
                  <td className="tabular-nums">{money(payment.amountPaisa)}</td>
                  <td>{payment.chequeDate ? day(payment.chequeDate) : "—"}</td>
                  <td>{payment.chequeEncashDate ? day(payment.chequeEncashDate) : "—"}</td>
                  <td>
                    <Badge
                      tone={
                        status === "Overdue"
                          ? "danger"
                          : status === "Due today"
                            ? "warning"
                            : status === "Cleared"
                              ? "success"
                              : "neutral"
                      }
                    >
                      {status}
                    </Badge>
                  </td>
                  <td>
                    {payment.chequeEncashDate && !payment.chequeClearedAt ? (
                      <Button
                        size="sm"
                        variant="mist"
                        aria-label={`Mark cheque for ${supplier}, ${money(payment.amountPaisa)}, as cleared`}
                        onClick={() => clear(payment.id)}
                      >
                        Mark cleared
                      </Button>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
