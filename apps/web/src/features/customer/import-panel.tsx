"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog-close";
import { messageOf } from "@/lib/api";
import { success } from "@/lib/notifications";
import { Panel } from "./panel";
import { customerApi } from "./api";

const columns = [
  "name",
  "customerType",
  "phone",
  "ntn",
  "strn",
  "filerStatus",
  "licenseNo",
  "licenseExpiry",
  "creditLimit",
  "creditDays",
  "balance",
];

const optional = columns.filter((column) => column !== "name");

const template =
  "name,customerType,phone,ntn,strn,filerStatus,licenseNo,licenseExpiry,creditLimit,creditDays,balance\r\n" +
  "Al-Shifa Medical Store,PHARMACY,03001234567,1234567-8,,FILER,DG-1234,2027-06-30,50000,30,12000\r\n";

function payload(row: Record<string, string>) {
  const data: Record<string, string> = { name: row.name ?? "" };
  for (const column of optional) {
    if (row[column]) data[column] = row[column];
  }
  return data;
}

async function read(file: File) {
  if (file.size > 5 * 1024 * 1024) throw Error("File exceeds 5 MB");
  const { parse } = await import("csv-parse/browser/esm/sync");
  const [header, ...rows] = parse(await file.text(), {
    bom: true,
    trim: true,
    skip_empty_lines: true,
    relax_column_count: true,
  }) as string[][];
  if (!header || header.join(",") !== columns.join(","))
    throw Error("Expected columns: " + columns.join(","));
  if (!rows.length || rows.length > 1000) throw Error("Choose a file with 1 to 1,000 rows.");
  return rows.map((row) => {
    const data: Record<string, string> = {};
    header.forEach((column, index) => {
      data[column] = String(row[index] ?? "").trim();
    });
    return data;
  });
}

export function ImportCustomers({
  branchId,
  busy,
  close,
  complete,
}: {
  branchId: string;
  busy: boolean;
  close: () => void;
  complete: () => void;
}) {
  const [file, setFile] = useState<File>();
  const [status, setStatus] = useState("");
  const [errors, setErrors] = useState<{ row: number; message: string }[]>([]);
  const [working, setWorking] = useState(false);

  async function upload() {
    if (!file) return;
    setWorking(true);
    setErrors([]);
    setStatus("Reading file…");
    let created = 0;
    let skipped = 0;
    const report: { row: number; message: string }[] = [];
    try {
      const rows = await read(file);
      const chunk = 100;
      for (let index = 0; index < rows.length; index += chunk) {
        const batch = rows.slice(index, index + chunk).map(payload);
        const result = await customerApi.importRows(branchId, batch);
        created += result.created;
        skipped += result.skipped;
        for (const error of result.errors) {
          report.push({ row: error.row + index, message: error.message });
        }
        setStatus(
          Math.min(rows.length, index + chunk) +
            " / " +
            rows.length +
            " checked · " +
            created +
            " created",
        );
      }
      setStatus(created + " created · " + (skipped || report.length) + " skipped");
      if (created) {
        success(created + " customers imported");
        complete();
      }
    } catch (error) {
      setStatus(created + " created. " + messageOf(error, "Import interrupted"));
    } finally {
      setErrors(report);
      setWorking(false);
    }
  }

  return (
    <Panel
      title="Import customers"
      close={close}
      busy={busy || working}
      footer={
        <div className="flex items-center justify-end gap-2">
          <DialogClose disabled={busy || working} onClick={close} />
          <Button disabled={!file || busy || working} onClick={() => void upload()}>
            {working ? "Importing…" : "Import file"}
          </Button>
        </div>
      }
    >
      <p className="text-small text-charcoal-600">
        CSV up to 1,000 rows. Opening balances post as customer ledger openings. Rows with a
        duplicate name and phone, an invalid licence pair or a bad amount are skipped and listed
        below.
      </p>
      <a
        className="block font-semibold text-cobalt-700"
        download="customers.csv"
        href={"data:text/csv;charset=utf-8," + encodeURIComponent(template)}
      >
        Download CSV template
      </a>
      <input
        aria-label="Customer CSV file"
        className="block w-full rounded-md border border-dashed border-line-strong p-4 text-small file:mr-3 file:cursor-pointer file:font-semibold file:text-cobalt-700"
        type="file"
        accept=".csv"
        disabled={busy || working}
        onChange={(event) => {
          setFile(event.target.files?.[0]);
          setErrors([]);
          setStatus("");
        }}
      />
      <p role="status" className="text-small font-semibold">
        {status}
      </p>
      {errors.length > 0 && (
        <>
          <a
            download="customer-import-errors.txt"
            className="font-semibold text-cobalt-700"
            href={
              "data:text/plain;charset=utf-8," +
              encodeURIComponent(
                errors.map((error) => "Row " + error.row + ": " + error.message).join("\n"),
              )
            }
          >
            Download error report
          </a>
          <ul className="max-h-52 space-y-1 overflow-auto text-small text-danger-500">
            {errors.slice(0, 50).map((error) => (
              <li key={error.row + ":" + error.message}>
                Row {error.row}: {error.message}
              </li>
            ))}
          </ul>
          {errors.length > 50 && <p>Showing the first 50 errors.</p>}
        </>
      )}
    </Panel>
  );
}
