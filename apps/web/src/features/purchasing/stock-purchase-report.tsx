import { useState } from "react";
import { formatPKR, wholesaleBoxFactor } from "@pharmix/shared";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { messageOf } from "@/lib/api";
import { saveReport } from "../app/report-export";
import { labelStyle, selectStyle } from "../catalog/data";
import { boxesPerPack, StockTable } from "./stock-tables";
import { day, type Snapshot } from "./types";

const purchaseDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Karachi" });
const monthName = new Intl.DateTimeFormat("en-PK", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
const monthLabel = (month: string) => monthName.format(new Date(`${month}-01T00:00:00Z`));
const historyColumns = [
  "Received",
  "GRN",
  "Supplier",
  "Medicine",
  "Manufacturer",
  "Batch",
  "Expiry",
  "Pack",
  "Purchased packs",
  "Bonus packs",
  "Unit cost",
  "Purchase cost",
];
const pageSize = 25;
type ReportRow = (string | number | bigint)[];

export function StockPurchaseReport({
  data,
  currentMonth,
  branchName,
  wholesale,
}: {
  data: Snapshot;
  currentMonth: string;
  branchName: string;
  wholesale: boolean;
}) {
  const [month, setMonth] = useState(currentMonth);
  const [supplier, setSupplier] = useState("");
  const [groupBy, setGroupBy] = useState<"supplier" | "manufacturer">("supplier");
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const { query, search, term } = useLocalSearch();

  const supplierNames = new Map(data.suppliers.map(({ id, name }) => [id, name]));
  const receipts = new Map(
    data.receipts
      .filter((receipt) => receipt.status !== "VOID")
      .map((receipt) => [
        receipt.id,
        {
          ...receipt,
          received: purchaseDate.format(new Date(receipt.createdAt)),
          supplierName:
            receipt.supplier?.name ?? supplierNames.get(receipt.supplierId) ?? "Unknown supplier",
        },
      ]),
  );
  const months = new Set([currentMonth]);
  const suppliers = new Map<string, string>();
  for (const receipt of receipts.values()) {
    months.add(receipt.received.slice(0, 7));
    suppliers.set(receipt.supplierId, receipt.supplierName);
  }
  const summary = new Map<
    string,
    { month: string; name: string; receipts: Set<string>; medicines: Set<string>; cost: bigint }
  >();
  const history: ReportRow[] = [];
  for (const batch of data.batches) {
    const receipt = receipts.get(batch.item.grnId);
    if (!receipt || batch.item.packs <= 0) continue;
    const receivedMonth = receipt.received.slice(0, 7);
    if ((month && month !== receivedMonth) || (supplier && supplier !== receipt.supplierId))
      continue;

    const manufacturer = batch.medicine.manufacturer;
    const manufacturerName = manufacturer?.name ?? "Unknown manufacturer";
    const companyId = groupBy === "supplier" ? receipt.supplierId : (manufacturer?.id ?? "");
    const name = groupBy === "supplier" ? receipt.supplierName : manufacturerName;
    const key = `${receivedMonth}/${companyId}`;
    const group = summary.get(key) ?? {
      month: receivedMonth,
      name,
      receipts: new Set<string>(),
      medicines: new Set<string>(),
      cost: 0n,
    };
    const unitCost = BigInt(batch.packCostPaisa);
    const cost = unitCost * BigInt(batch.item.packs);
    group.receipts.add(receipt.id);
    group.medicines.add(batch.medicineId);
    group.cost += cost;
    summary.set(key, group);

    const medicine = [batch.medicine.brand, batch.medicine.strength].filter(Boolean).join(" ");
    if (
      term &&
      ![medicine, manufacturerName, receipt.supplierName, receipt.number, batch.batchNo].some(
        (value) => value.toLowerCase().includes(term),
      )
    )
      continue;
    history.push([
      receipt.received,
      receipt.number,
      receipt.supplierName,
      medicine,
      manufacturerName,
      batch.batchNo,
      day(batch.expiry),
      wholesale
        ? boxesPerPack(
            batch.packSize,
            wholesaleBoxFactor(batch.medicine.unit, batch.medicine.units),
          )
        : `${batch.packSize} ${batch.medicine.unit}`,
      batch.item.packs,
      batch.item.bonus,
      unitCost,
      cost,
    ]);
  }
  history.sort(
    (a, b) => String(b[0]).localeCompare(String(a[0])) || String(b[1]).localeCompare(String(a[1])),
  );
  const summaryRows = [...summary.values()]
    .sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name))
    .map(({ month, name, receipts, medicines, cost }) => [
      monthLabel(month),
      name,
      receipts.size,
      medicines.size,
      cost,
    ]);
  const summaryColumns = [
    "Month",
    groupBy === "supplier" ? "Supplier" : "Manufacturer",
    "Receipts",
    "Medicines",
    "Purchase cost",
  ];
  const totalPages = Math.max(1, Math.ceil(history.length / pageSize));
  const currentPage = Math.min(page, totalPages);
  const first = (currentPage - 1) * pageSize;

  async function exportExcel(title: string, columns: string[], rows: ReportRow[]) {
    setExporting(true);
    setError("");
    try {
      await saveReport(
        "xlsx",
        title,
        [
          branchName,
          month ? monthLabel(month) : "All months",
          supplier ? suppliers.get(supplier) : "All suppliers",
        ]
          .filter(Boolean)
          .join(" / "),
        columns,
        rows.map((row) =>
          row.map((value) => (typeof value === "bigint" ? Number(value) / 100 : value)),
        ),
        columns.map((column) => column === "Unit cost" || column === "Purchase cost"),
      );
    } catch (e) {
      setError(messageOf(e, "Could not export the stock purchase report"));
    } finally {
      setExporting(false);
    }
  }

  return (
    <section className="surface min-w-0 space-y-6 p-5 sm:p-6" aria-label="Stock purchase report">
      <header className="grid gap-4 sm:grid-cols-3">
        <label className={labelStyle}>
          Month
          <select
            className={selectStyle}
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All months</option>
            {[...months]
              .sort()
              .reverse()
              .map((value) => (
                <option key={value} value={value}>
                  {monthLabel(value)}
                </option>
              ))}
          </select>
        </label>
        <label className={labelStyle}>
          Supplier
          <select
            className={selectStyle}
            value={supplier}
            onChange={(e) => {
              setSupplier(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All suppliers</option>
            {[...suppliers]
              .sort((a, b) => a[1].localeCompare(b[1]))
              .map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
          </select>
        </label>
        <label className={labelStyle}>
          Group summary by
          <select
            className={selectStyle}
            value={groupBy}
            onChange={(e) =>
              setGroupBy(e.target.value === "manufacturer" ? "manufacturer" : "supplier")
            }
          >
            <option value="supplier">Supplier</option>
            <option value="manufacturer">Manufacturer</option>
          </select>
        </label>
      </header>
      {error && <Alert tone="danger">{error}</Alert>}
      <section className="space-y-3" aria-label="Monthly purchase summary">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-h3 font-bold">Monthly purchase summary</h2>
          <Button
            size="sm"
            variant="mist"
            disabled={exporting || !summaryRows.length}
            onClick={() =>
              void exportExcel(
                `Monthly purchase summary by ${groupBy}`,
                summaryColumns,
                summaryRows,
              )
            }
          >
            Export summary to Excel
          </Button>
        </header>
        <p className="text-small text-charcoal-600">
          Purchase cost is the gross value before returns. Bonus packs add no purchase cost.
        </p>
        <ReportTable
          label="Monthly purchase summary"
          columns={summaryColumns}
          rows={summaryRows}
          numericFrom={2}
        />
      </section>
      <section className="space-y-3" aria-label="Stock purchase history">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-h3 font-bold">Stock purchase history</h2>
          <Button
            size="sm"
            variant="mist"
            disabled={exporting || !history.length}
            onClick={() => void exportExcel("Stock purchase history", historyColumns, history)}
          >
            Export history to Excel
          </Button>
        </header>
        <SearchField
          label="Search purchase history"
          placeholder="Medicine, company, GRN or batch"
          value={query}
          onChange={(e) => {
            search(e.target.value);
            setPage(1);
          }}
        />
        <ReportTable
          label="Stock purchase history"
          columns={historyColumns}
          rows={history.slice(first, first + pageSize)}
          numericFrom={8}
        />
        {totalPages > 1 && (
          <nav
            className="flex flex-wrap items-center justify-end gap-3"
            aria-label="Purchase history pages"
          >
            <span className="text-small" aria-live="polite">
              Showing {first + 1}–{Math.min(first + pageSize, history.length)} of {history.length}
            </span>
            <Button
              size="sm"
              variant="mist"
              disabled={currentPage === 1}
              onClick={() => setPage(currentPage - 1)}
            >
              Previous
            </Button>
            <Button
              size="sm"
              variant="mist"
              disabled={currentPage === totalPages}
              onClick={() => setPage(currentPage + 1)}
            >
              Next
            </Button>
          </nav>
        )}
      </section>
    </section>
  );
}

function ReportTable({
  label,
  columns,
  rows,
  numericFrom,
}: {
  label: string;
  columns: string[];
  rows: ReportRow[];
  numericFrom: number;
}) {
  if (!rows.length)
    return <p className="text-small text-charcoal-600">No purchases match these filters.</p>;

  return (
    <StockTable label={label} columns={columns} numericFrom={numericFrom}>
      {rows.map((row, index) => (
        <tr key={index} className="hover:bg-ivory-100">
          {row.map((value, column) => (
            <td
              key={columns[column]}
              className={
                column >= numericFrom
                  ? "whitespace-nowrap text-right tabular-nums"
                  : "whitespace-nowrap"
              }
            >
              {typeof value === "bigint" ? formatPKR(value) : value}
            </td>
          ))}
        </tr>
      ))}
    </StockTable>
  );
}
