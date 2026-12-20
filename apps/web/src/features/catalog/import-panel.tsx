import { useState } from "react";
import { Button } from "@/components/ui/button";
import { messageOf } from "@/lib/api";
import { cn } from "@/lib/cn";
import { catalog, groups, medicineGroups, type Group } from "./data";
import { success } from "@/lib/notifications";

type Missing = { group: Group; name: string };

const required = [
  "brand",
  "generic",
  "form",
  "strength",
  "manufacturer",
  "category",
  "unit",
  "price",
];
const flags = ["controlled", "prescriptionRequired"];
const templateColumns = [...required, "formula", "buyingPrice", ...flags, "units"];
const ignoredColumns = ["barcode", "schedule", "hsCode", "taxCategory", "isTaxInclusive"];
const columns = [...templateColumns, ...ignoredColumns];
async function read(file: File) {
  if (file.size > 10 * 1024 * 1024) throw Error("File exceeds 10 MB");
  const rows: unknown[][] = file.name.toLowerCase().endsWith(".xlsx")
    ? await (await import("read-excel-file")).default(file)
    : (await import("csv-parse/browser/esm/sync")).parse(await file.text(), {
        bom: true,
        trim: true,
        relax_column_count: true,
      });
  const header = rows.shift()?.map((cell) => String(cell ?? "").trim()) ?? [];
  if (
    header.some((key) => !columns.includes(key)) ||
    new Set(header).size !== header.length ||
    required.some((key) => !header.includes(key))
  )
    throw Error("Invalid headers. Use the CSV template.");
  if (!rows.length || rows.length > 10000) throw Error("Choose a file with 1 to 10,000 data rows.");
  return rows
    .map((row, index) => {
      const data: Record<string, unknown> = {};
      if (row.length > header.length) return { index, data: { extraColumns: true } };
      header.forEach((key, i) => {
        const value = String(row[i] ?? "").trim();
        if (!value || ignoredColumns.includes(key)) return;
        if (flags.includes(key)) {
          data[key] = /^(true|yes|1)$/i.test(value)
            ? true
            : /^(false|no|0)$/i.test(value)
              ? false
              : value;
        } else if (key === "units") {
          data.units = value.split("|").map((pair) => {
            const [name, count] = pair.split("=");
            return { name, factor: /^[^=]+=\d+$/.test(pair) ? Number(count) : 0 };
          });
        } else data[key] = value;
      });
      return { index, data };
    })
    .filter((row) => Object.keys(row.data).length);
}

export async function importBatches<T>(
  rows: T[],
  payload: (row: T) => unknown,
  checked: (count: number, result: import("./data").ImportResult) => void,
) {
  for (let i = 0; i < rows.length;) {
    const batch = rows.slice(i, i + 100).map(payload);
    while (batch.length > 1 && new Blob([JSON.stringify(batch)]).size > 90000)
      batch.splice(Math.ceil(batch.length / 2));
    const result = await catalog.importRows(batch);
    checked(batch.length, result);
    i += batch.length;
  }
}

export function ImportPanel({
  complete,
  busy,
  setBusy,
  wholesale,
}: {
  complete: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
  wholesale: boolean;
}) {
  const [file, setFile] = useState<File>();
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  const [missing, setMissing] = useState<Missing[]>([]);

  async function addReference(entry: Missing) {
    setBusy(true);
    try {
      await catalog.save("references/" + entry.group, { name: entry.name });
      setMissing((prev) => prev.filter((item) => item !== entry));
      setStatus("List updated. Click Import file to check again.");
      complete();
      success(groups[entry.group] + " added");
    } catch (error) {
      setStatus(messageOf(error, "Could not update list"));
    } finally {
      setBusy(false);
    }
  }

  async function upload(skipMissing = false) {
    if (!file) return;
    setBusy(true);
    setErrors([]);
    setStatus("Reading file…");
    let created = 0;
    const report: string[] = [];
    try {
      const rows = await read(file);
      if (!rows.length) throw Error("No data rows found");
      setMissing([]);
      if (!skipMissing) {
        const refs = await catalog.references();
        const absent = medicineGroups.flatMap((group) => {
          const known = new Set(refs[group].map((entry) => entry.name));
          const names = new Set<string>();
          for (const { data } of rows) {
            const name = data[group];
            if (typeof name === "string" && !known.has(name)) names.add(name);
          }
          return Array.from(names, (name) => ({ group, name }));
        });
        if (absent.length) {
          setMissing(absent);
          setStatus("Import paused. Add missing names or correct the file, then try again.");
          return;
        }
      }
      let i = 0;
      await importBatches(
        rows,
        (row) => row.data,
        (count, result) => {
          created += result.created;
          for (const error of result.errors)
            report.push("Row " + (rows[i + error.index].index + 2) + ": " + error.message);
          i += count;
          setStatus(i + " / " + rows.length + " checked");
        },
      );
      setStatus(created + " imported · " + report.length + " rejected");
    } catch (error) {
      setStatus(created + " imported. " + messageOf(error, "Import interrupted"));
    } finally {
      setErrors(report);
      setBusy(false);
      if (created) complete();
    }
  }
  return (
    <section className="space-y-4">
      <h2 className="text-h3 font-semibold">Import medicines</h2>
      <p className="text-small">
        CSV or Excel (.xlsx), first sheet, up to 10,000 rows. Match names in Lists exactly. Enter
        {wholesale
          ? " Box in the unit column and Carton=10 in units for a carton of 10 boxes. Buying and selling prices are per box in PKR."
          : " pack sizes as Strip=10|Box=100. Buying and selling prices are per base unit in PKR."}{" "}
        Use true or false for flags. Optional <strong>formula</strong> column = salt/formula name.
        Existing medicines are skipped.
      </p>
      <a
        className="block font-semibold text-cobalt-700"
        download="medicines.csv"
        href={
          "data:text/csv;charset=utf-8," + encodeURIComponent(templateColumns.join(",") + "\r\n")
        }
      >
        Download CSV template
      </a>
      <input
        aria-label="Medicine file"
        className={cn(
          "block w-full rounded-md border border-dashed p-4 text-small file:mr-3 file:cursor-pointer file:font-semibold file:text-cobalt-700",
          file ? "border-[var(--success-accent)]" : "border-line-strong",
        )}
        type="file"
        accept=".csv,.xlsx"
        disabled={busy}
        onChange={(e) => {
          setFile(e.target.files?.[0]);
          setMissing([]);
          setErrors([]);
          setStatus("");
        }}
      />
      <div className="flex justify-end">
        <Button type="button" onClick={() => upload()} disabled={busy || !file}>
          Import file
        </Button>
      </div>
      <p role="status">{status}</p>
      {missing.length > 0 && (
        <div className="space-y-3 rounded-lg border border-line-soft p-3 text-small">
          <h3 className="font-semibold">Missing in Lists ({missing.length})</h3>
          <ul className="max-h-48 divide-y divide-line-soft overflow-y-auto">
            {missing.slice(0, 100).map((entry) => (
              <li
                key={entry.group + ":" + entry.name}
                className="flex items-center justify-between gap-2 py-2"
              >
                <span className="min-w-0 break-words">
                  {groups[entry.group]} · <strong>{entry.name}</strong>
                </span>
                <Button
                  type="button"
                  variant="mist"
                  size="sm"
                  disabled={busy}
                  onClick={() => addReference(entry)}
                >
                  Add
                </Button>
              </li>
            ))}
          </ul>
          {missing.length > 100 && <p>Showing the first 100 missing names.</p>}
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => upload(true)}
          >
            Import valid rows only
          </Button>
        </div>
      )}
      {errors.length > 0 && (
        <>
          <a
            download="import-errors.txt"
            className="font-semibold text-cobalt-700"
            href={"data:text/plain;charset=utf-8," + encodeURIComponent(errors.join("\n"))}
          >
            Download error report
          </a>
          <ul className="text-small text-danger-500">
            {errors.slice(0, 20).map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
