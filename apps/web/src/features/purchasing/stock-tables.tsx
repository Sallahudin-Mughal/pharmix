import { useState, type ReactNode } from "react";
import { formatPKR } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { day, type Batch, type Order } from "./types";

const numberCell = "whitespace-nowrap text-right tabular-nums";
const itemCell = "min-w-36 max-w-64 font-semibold [overflow-wrap:anywhere]";
const money = (paisa: number) => formatPKR(BigInt(paisa));

function StockTable({
  label,
  columns,
  numericFrom,
  children,
}: {
  label: string;
  columns: string[];
  numericFrom: number;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-line-soft"
    >
      <table aria-label={label} className="w-full text-left text-small">
        <thead className="whitespace-nowrap bg-mist-50 text-charcoal-700">
          <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold">
            {columns.map((column, index) => (
              <th scope="col" key={column} className={index >= numericFrom ? "text-right" : ""}>
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-line-soft [&_td]:px-3 [&_td]:py-3 [&_th]:px-3 [&_th]:py-3">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function OrderItemsTable({ order }: { order: Order }) {
  return (
    <StockTable
      label={`Items in ${order.number}`}
      columns={["Medicine", "Paid cartons", "Packs per carton", "Cost per carton", "Line total"]}
      numericFrom={1}
    >
      {order.purchaseOrderItemRows.map((item, index) => (
        <tr key={index} className="hover:bg-ivory-100">
          <th scope="row" className={itemCell}>
            {item.label}
          </th>
          <td className={numberCell}>{item.packs}</td>
          <td className={numberCell}>{item.packSize}</td>
          <td className={numberCell}>{money(item.packCostPaisa)}</td>
          <td className={numberCell}>
            {formatPKR(BigInt(item.packs) * BigInt(item.packCostPaisa))}
          </td>
        </tr>
      ))}
    </StockTable>
  );
}

export function ReceiptStockTable({ number, batches }: { number: string; batches: Batch[] }) {
  if (!batches.length)
    return <p className="text-small text-charcoal-600">No stock batches on this receipt.</p>;
  return (
    <StockTable
      label={`Stock batches on ${number}`}
      columns={[
        "Medicine",
        "Batch no.",
        "Expiry",
        "Paid cartons",
        "Bonus cartons",
        "Packs per carton",
        "Current stock",
        "Cost per carton",
        "MRP per carton",
        "Trade price per carton",
      ]}
      numericFrom={3}
    >
      {batches.map((batch) => (
        <tr key={batch.id} className="hover:bg-ivory-100">
          <th scope="row" className={itemCell}>
            {batch.medicine.brand} {batch.medicine.strength}
          </th>
          <td className="min-w-24 [overflow-wrap:anywhere]">{batch.batchNo}</td>
          <td className="whitespace-nowrap">{day(batch.expiry)}</td>
          <td className={numberCell}>{batch.item.packs}</td>
          <td className={numberCell}>{batch.item.bonus}</td>
          <td className={numberCell}>{batch.packSize}</td>
          <td className={`${numberCell} font-semibold`}>
            {batch.quantity} {batch.medicine.unit}
          </td>
          <td className={numberCell}>{money(batch.packCostPaisa)}</td>
          <td className={numberCell}>{money(batch.mrpPaisa)}</td>
          <td className={numberCell}>{money(batch.tpPaisa)}</td>
        </tr>
      ))}
    </StockTable>
  );
}

export function ReturnStockForm({
  batches,
  receiptNumbers,
  onSubmit,
}: {
  batches: Batch[];
  receiptNumbers: ReadonlyMap<string, string>;
  onSubmit: (values: {
    quantity: number;
    batchId: string;
    reason: FormDataEntryValue | null;
  }) => void;
}) {
  const [batchId, setBatchId] = useState("");
  const stock = batches.filter((batch) => batch.quantity > 0);
  const selected = stock.find((batch) => batch.id === batchId);
  if (!stock.length) {
    return (
      <p className="text-small text-charcoal-600">
        No stock available to return for this supplier.
      </p>
    );
  }
  return (
    <form
      className="min-w-0 space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!selected) return;
        const data = new FormData(event.currentTarget);
        onSubmit({
          quantity: Number(data.get("quantity")),
          batchId: selected.id,
          reason: data.get("reason"),
        });
      }}
    >
      <fieldset className="min-w-0 space-y-2">
        <legend className="pb-2 font-semibold">
          Select a batch to return <RequiredMark />
        </legend>
        <StockTable
          label="Stock available for purchase return"
          columns={["Select", "Medicine", "Receipt", "Batch no.", "Expiry", "Available stock"]}
          numericFrom={5}
        >
          {stock.map((batch) => {
            const receiptNumber = receiptNumbers.get(batch.item.grnId);
            return (
              <tr
                key={batch.id}
                className={batch.id === selected?.id ? "bg-mist-50" : "hover:bg-ivory-100"}
              >
                <td>
                  <input
                    type="radio"
                    name="batch"
                    value={batch.id}
                    checked={batch.id === selected?.id}
                    onChange={() => setBatchId(batch.id)}
                    aria-label={`Select ${batch.medicine.brand} ${batch.medicine.strength}, batch ${batch.batchNo}, receipt ${receiptNumber ?? "unknown"}`}
                    className="size-4 accent-cobalt-600"
                    required
                  />
                </td>
                <th scope="row" className={itemCell}>
                  {batch.medicine.brand} {batch.medicine.strength}
                </th>
                <td className="whitespace-nowrap">{receiptNumber ?? "—"}</td>
                <td className="min-w-24 [overflow-wrap:anywhere]">{batch.batchNo}</td>
                <td className="whitespace-nowrap">{day(batch.expiry)}</td>
                <td className={`${numberCell} font-semibold`}>
                  {batch.quantity} {batch.medicine.unit}
                </td>
              </tr>
            );
          })}
        </StockTable>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          key={selected?.id ?? "no-batch"}
          label="Packs to return (base units)"
          name="quantity"
          required
          type="number"
          min={1}
          max={selected?.quantity}
          disabled={!selected}
        />
        <Field label="Reason" name="reason" required maxLength={150} />
      </div>
      <p className="text-small">
        Returns credit paid units first. Bonus units have no refund value.
      </p>
      <Button type="submit" disabled={!selected}>
        Post return
      </Button>
    </form>
  );
}
