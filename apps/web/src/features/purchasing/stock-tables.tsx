import { Fragment, useId, useState, type ReactNode } from "react";
import { formatPKR, formatWholesaleBoxes, wholesaleBoxFactor } from "@pharmix/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { EyeIcon, PencilIcon, TrashIcon } from "@/components/ui/icons";
import { day, due, type Batch, type Order, type Receipt } from "./types";

const numberCell = "whitespace-nowrap text-right tabular-nums";
const itemCell = "min-w-36 max-w-64 font-semibold [overflow-wrap:anywhere]";
const money = (paisa: number) => formatPKR(BigInt(paisa));

export function StockTable({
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
      className="min-w-0 max-w-full overflow-x-auto rounded-lg border border-line-soft [container-type:inline-size] focus-visible:outline focus-visible:outline-2 focus-visible:outline-cobalt-600"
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
        <tbody className="divide-y divide-line-soft [&>tr>td]:px-3 [&>tr>td]:py-3 [&>tr>th]:px-3 [&>tr>th]:py-3">
          {children}
        </tbody>
      </table>
    </div>
  );
}

export function boxesPerPack(size: number, factor: number | undefined) {
  if (!factor || size % factor) return "Legacy pack";
  return size === factor ? "1 box" : `Carton × ${size / factor} boxes`;
}

export function OrderItemsTable({ order, wholesale }: { order: Order; wholesale: boolean }) {
  return (
    <StockTable
      label={`Items in ${order.number}`}
      columns={[
        "Medicine",
        wholesale ? "Paid packs" : "Paid cartons",
        wholesale ? "Purchase pack" : "Packs per carton",
        wholesale ? "Cost per pack" : "Cost per carton",
        "Line total",
      ]}
      numericFrom={1}
    >
      {order.purchaseOrderItemRows.map((item, index) => (
        <tr key={index} className="hover:bg-ivory-100">
          <th scope="row" className={itemCell}>
            {item.label}
          </th>
          <td className={numberCell}>{item.packs}</td>
          <td className={numberCell}>
            {wholesale
              ? boxesPerPack(
                  item.packSize,
                  wholesaleBoxFactor(item.medicine?.unit, item.medicine?.units),
                )
              : item.packSize}
          </td>
          <td className={numberCell}>{money(item.packCostPaisa)}</td>
          <td className={numberCell}>
            {formatPKR(BigInt(item.packs) * BigInt(item.packCostPaisa))}
          </td>
        </tr>
      ))}
    </StockTable>
  );
}

const receiptColumns = [
  "GRN number",
  "Received",
  "Status",
  "Total",
  "Paid",
  "Returned",
  "Due",
  "Batches",
];

export function GoodsReceiptsTable({
  receipts,
  batchesByReceipt,
  wholesale,
  onEdit,
  onRemove,
  onVoid,
}: {
  receipts: Receipt[];
  batchesByReceipt: ReadonlyMap<string, Batch[]>;
  wholesale: boolean;
  onEdit: (batch: Batch) => void;
  onRemove: (batch: Batch) => void;
  onVoid: (receipt: Receipt) => void;
}) {
  const detailsId = useId();
  const [openReceipt, setOpenReceipt] = useState<string | null>(null);

  return (
    <section aria-labelledby={`${detailsId}-heading`} className="space-y-3">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 id={`${detailsId}-heading`} className="text-h3 font-bold">
          Goods receipts
        </h2>
        <span className="text-small font-medium text-charcoal-600">
          {receipts.length} {receipts.length === 1 ? "receipt" : "receipts"}
        </span>
      </header>
      {receipts.length === 0 ? (
        <p className="rounded-lg border border-line-soft bg-mist-50 px-4 py-5 text-small text-charcoal-600">
          No goods receipts for this supplier yet.
        </p>
      ) : (
        <StockTable label="Goods receipts" columns={receiptColumns} numericFrom={3}>
          {receipts.map((receipt) => {
            const expanded = openReceipt === receipt.id;
            const rowId = `${detailsId}-${receipt.id}`;
            const amountDue = due(receipt);
            const batches = batchesByReceipt.get(receipt.id) ?? [];
            const unpaid = receipt.status === "UNPAID" && receipt.returnedPaisa === 0;

            return (
              <Fragment key={receipt.id}>
                <tr className={expanded ? "bg-cobalt-50" : "hover:bg-ivory-100"}>
                  <th scope="row" className="whitespace-nowrap font-semibold">
                    {receipt.number}
                  </th>
                  <td className="whitespace-nowrap tabular-nums text-charcoal-600">
                    <time dateTime={day(receipt.createdAt)}>{day(receipt.createdAt)}</time>
                  </td>
                  <td className="whitespace-nowrap">
                    <Badge
                      tone={
                        receipt.status === "PAID"
                          ? "success"
                          : receipt.status === "PARTIAL"
                            ? "warning"
                            : "danger"
                      }
                    >
                      {receipt.status}
                    </Badge>
                  </td>
                  <td className={`${numberCell} font-semibold`}>{money(receipt.totalPaisa)}</td>
                  <td className={numberCell}>{money(receipt.paidPaisa)}</td>
                  <td className={numberCell}>{money(receipt.returnedPaisa)}</td>
                  <td
                    className={`${numberCell} font-semibold ${amountDue > 0 ? "text-danger-500" : "text-charcoal-600"}`}
                  >
                    {money(amountDue)}
                  </td>
                  <td className="whitespace-nowrap text-right">
                    <Button
                      size="sm"
                      variant={expanded ? "ghost" : "mist"}
                      leadingIcon={expanded ? undefined : <EyeIcon />}
                      aria-expanded={expanded}
                      aria-controls={rowId}
                      aria-label={`${expanded ? "Hide" : "View"} stock batches for ${receipt.number}`}
                      onClick={() => setOpenReceipt(expanded ? null : receipt.id)}
                    >
                      {expanded ? "Hide" : `View (${batches.length})`}
                    </Button>
                  </td>
                </tr>
                <tr id={rowId} hidden={!expanded} className="bg-mist-50">
                  {expanded && (
                    <td colSpan={receiptColumns.length} className="!p-0">
                      <section className="max-w-[100cqw] space-y-2 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-small font-semibold">
                            Stock batches for {receipt.number}
                          </h3>
                          {unpaid && batches.length > 0 && batches.every(unchanged) && (
                            <Button
                              size="sm"
                              variant="mist"
                              className="size-11 border-danger-500 p-0 text-danger-500 hover:bg-danger-50"
                              aria-label={`Remove receipt ${receipt.number}`}
                              title="Remove receipt"
                              onClick={() => onVoid(receipt)}
                            >
                              <TrashIcon />
                            </Button>
                          )}
                        </div>
                        <ReceiptStockTable
                          number={receipt.number}
                          batches={batches}
                          wholesale={wholesale}
                          onEdit={unpaid && !receipt.orderId ? onEdit : undefined}
                          onRemove={onRemove}
                        />
                      </section>
                    </td>
                  )}
                </tr>
              </Fragment>
            );
          })}
        </StockTable>
      )}
    </section>
  );
}

function unchanged(batch: Batch) {
  return batch.quantity === (batch.item.packs + batch.item.bonus) * batch.packSize;
}

function ReceiptStockTable({
  number,
  batches,
  wholesale,
  onEdit,
  onRemove,
}: {
  number: string;
  batches: Batch[];
  wholesale: boolean;
  onEdit?: (batch: Batch) => void;
  onRemove: (batch: Batch) => void;
}) {
  if (!batches.length)
    return <p className="text-small text-charcoal-600">No stock batches on this receipt.</p>;
  return (
    <StockTable
      label={`Stock batches on ${number}`}
      columns={[
        "Medicine",
        "Batch no.",
        "Expiry",
        wholesale ? "Paid packs" : "Paid cartons",
        wholesale ? "Bonus packs" : "Bonus cartons",
        wholesale ? "Purchase pack" : "Packs per carton",
        "Current stock",
        wholesale ? "Cost / pack" : "Cost / carton",
        wholesale ? "MRP / pack" : "MRP / carton",
        wholesale ? "Trade price / pack" : "Trade price / carton",
        ...(onEdit ? ["Actions"] : []),
      ]}
      numericFrom={3}
    >
      {batches.map((batch) => (
        <tr key={batch.id} className="hover:bg-ivory-100">
          <th scope="row" className={itemCell}>
            {batch.medicine.brand} {batch.medicine.strength}
          </th>
          <td className="min-w-32 max-w-48 font-mono [overflow-wrap:anywhere]">{batch.batchNo}</td>
          <td className="whitespace-nowrap">{day(batch.expiry)}</td>
          <td className={numberCell}>{batch.item.packs}</td>
          <td className={numberCell}>{batch.item.bonus}</td>
          <td className={numberCell}>
            {wholesale
              ? boxesPerPack(
                  batch.packSize,
                  wholesaleBoxFactor(batch.medicine.unit, batch.medicine.units),
                )
              : batch.packSize}
          </td>
          <td className={`${numberCell} font-semibold`}>
            {wholesale
              ? formatWholesaleBoxes(
                  batch.quantity,
                  wholesaleBoxFactor(batch.medicine.unit, batch.medicine.units),
                )
              : `${batch.quantity} ${batch.medicine.unit}`}
          </td>
          <td className={numberCell}>{money(batch.packCostPaisa)}</td>
          <td className={numberCell}>{money(batch.mrpPaisa)}</td>
          <td className={numberCell}>{money(batch.tpPaisa)}</td>
          {onEdit && (
            <td className={numberCell}>
              {batch.item.packs > 0 && unchanged(batch) && (
                <div className="flex justify-end gap-2">
                  <Button
                    size="sm"
                    variant="mist"
                    className="size-11 p-0"
                    title="Edit stock batch"
                    onClick={() => onEdit(batch)}
                    aria-label={`Edit stock batch ${batch.batchNo}`}
                  >
                    <PencilIcon />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    className="size-11 p-0 text-danger-500 hover:bg-danger-50"
                    title="Remove stock batch"
                    onClick={() => onRemove(batch)}
                    aria-label={`Remove stock batch ${batch.batchNo}`}
                  >
                    <TrashIcon />
                  </Button>
                </div>
              )}
            </td>
          )}
        </tr>
      ))}
    </StockTable>
  );
}

export function ReturnStockForm({
  batches,
  receiptNumbers,
  onSubmit,
  wholesale,
}: {
  batches: Batch[];
  receiptNumbers: ReadonlyMap<string, string>;
  wholesale: boolean;
  onSubmit: (values: {
    quantity: number;
    batchId: string;
    reason: FormDataEntryValue | null;
    stockUnit?: "Box";
  }) => void;
}) {
  const [batchId, setBatchId] = useState("");
  const availablePacks = (batch: Batch) =>
    wholesale
      ? Math.floor(
          batch.quantity /
            (wholesaleBoxFactor(batch.medicine.unit, batch.medicine.units) ?? Infinity),
        )
      : batch.quantity;
  const stock = batches.filter((batch) => availablePacks(batch) > 0);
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
          ...(wholesale && { stockUnit: "Box" as const }),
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
                  {wholesale
                    ? formatWholesaleBoxes(
                        batch.quantity,
                        wholesaleBoxFactor(batch.medicine.unit, batch.medicine.units),
                      )
                    : `${batch.quantity} ${batch.medicine.unit}`}
                </td>
              </tr>
            );
          })}
        </StockTable>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          key={selected?.id ?? "no-batch"}
          label={wholesale ? "Boxes to return" : "Packs to return (base units)"}
          name="quantity"
          required
          type="number"
          min={1}
          max={selected ? availablePacks(selected) : undefined}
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
