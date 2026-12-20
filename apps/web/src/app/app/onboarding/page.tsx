"use client";

import { LoadingSkeleton } from "@/components/ui/skeleton";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { branchApi, request, messageOf, type Branch, type Tenant } from "@/lib/api";
import { success } from "@/lib/notifications";
import { useSession } from "@/features/app/session";
import { formatPKR } from "@pharmix/shared";

const steps = ["Business", "Branch", "Stock", "Customers", "Suppliers", "Go live"];
const templates = {
  stock: "barcode,batch,expiry,units,packSize,cost,mrp",
  customers: "name,phone,balance",
  suppliers: "name,phone,balance",
};
type Kind = keyof typeof templates;
type Log = {
  action: string;
  createdAt: string;
  after: { operator?: string; reason?: string; count?: number; total?: string };
};
type Status = { history: Log[]; access: Log[]; sales: number };
type Row = Record<string, string>;
const input = "block w-full rounded-xl border border-line-soft bg-white px-3 py-2 mt-1";

export default function Setup() {
  const { user, tenant, activeBranch } = useSession();
  if (user?.role !== "OWNER") return <p>Only the pharmacy owner can access setup.</p>;
  return activeBranch && tenant ? (
    <Wizard key={activeBranch.id} branch={activeBranch} tenant={tenant} />
  ) : (
    <Link href="/app/branches">Choose an active branch to begin</Link>
  );
}
function Wizard({ branch, tenant }: { branch: Branch; tenant: Tenant }) {
  const { refresh } = useSession();
  const path = "/onboarding/" + branch.id;
  const [status, set] = useState<Status>();
  const [step, go] = useState(0);
  const [busy, wait] = useState(false);
  const [error, fail] = useState("");
  const [verified, verify] = useState(false);
  const [rows, preview] = useState<Row[]>([]);
  const kind = ["", "", "stock", "customers", "suppliers", ""][step] as Kind | "";
  const wholesaleStock = kind === "stock" && tenant.businessType === "WHOLESALE";
  const headers = wholesaleStock
    ? "barcode,batch,expiry,stockUnit,units,packSize,cost,mrp,trade"
    : kind
      ? templates[kind]
      : "";
  const complete = status?.history.some((r) => r.action === "setup.complete");
  function change(i: number) {
    verify(false);
    go(i);
    preview([]);
    fail("");
  }
  useEffect(() => {
    let live = true;
    request<Status>(path)
      .then((s) => {
        if (live) set(s);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Could not load setup"));
      });
    return () => {
      live = false;
    };
  }, [path]);
  async function read(file?: File) {
    preview([]);
    fail("");
    if (!file || !kind) return;
    wait(true);
    try {
      if (file.size > 95000) throw Error("Split this CSV into files below 95 KB.");
      const { parse } = await import("csv-parse/browser/esm/sync");
      const [header, ...data] = parse(await file.text(), {
        bom: true,
        trim: true,
        skip_empty_lines: true,
      }) as string[][];
      if (header?.join(",") !== headers) throw Error("Expected columns: " + headers);
      if (!data.length || data.length > 500) throw Error("Choose a file with 1–500 records.");
      preview(data.map((r) => Object.fromEntries(header.map((h, i) => [h, r[i]]))));
    } catch (e) {
      fail(e instanceof Error ? e.message : "Invalid CSV");
    } finally {
      wait(false);
    }
  }
  async function save(form: FormData) {
    wait(true);
    fail("");
    try {
      if (step === 1) {
        await branchApi.update(branch.id, {
          name: String(form.get("name")),
          code: String(form.get("code")),
          address: String(form.get("address")),
          phone: String(form.get("phone")),
        });
      } else {
        await request(path, {
          body:
            step === 0
              ? { kind: "business", name: form.get("name") }
              : kind
                ? { kind, rows }
                : { kind: "complete", verified },
        });
      }
      success(kind ? rows.length + " records imported" : "Setup saved");
      if (step < 2) await refresh();
      set(await request<Status>(path));
      change(Math.min(5, step + 1));
    } catch (e) {
      fail(messageOf(e, "Check the fields and try again"));
    } finally {
      wait(false);
    }
  }
  return (
    <div className="space-y-5">
      <header>
        <p className="eyebrow">
          {branch.code} · {branch.name}
        </p>
        <h1 className="text-h1 font-extrabold">Pharmacy setup</h1>
      </header>
      {error && (
        <p role="alert" className="break-words text-danger-500">
          {error}
        </p>
      )}
      {!status && !error && <LoadingSkeleton label="Loading pharmacy setup" variant="form" />}
      {status && !complete && (
        <>
          <nav
            aria-label="Setup steps"
            className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6"
          >
            {steps.map((s, i) => (
              <button
                key={s}
                disabled={busy}
                onClick={() => change(i)}
                aria-current={step === i ? "step" : undefined}
                className="step-link"
              >
                <span>{i + 1}</span>
                {s}
              </button>
            ))}
          </nav>
          <form
            key={step}
            className="surface space-y-5 p-6"
            onSubmit={(e) => {
              e.preventDefault();
              void save(new FormData(e.currentTarget));
            }}
          >
            <h2 className="text-xl font-bold">
              {
                [
                  "Business information",
                  "Set up this branch",
                  "Opening stock",
                  "Customer receivables",
                  "Supplier payables",
                  "Review before your first sale",
                ][step]
              }
            </h2>
            {step < 2 && (
              <div className="grid gap-4 sm:grid-cols-2">
                <label>
                  {step ? "Branch" : "Business"} name *
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    name="name"
                    defaultValue={step ? branch.name : tenant.name}
                    className={input}
                  />
                </label>
                {step === 0 ? (
                  <p className="self-center text-sm">
                    Pharmacy code <strong>{tenant.slug}</strong> · {tenant.businessType} ·{" "}
                    <Link className="text-cobalt-700" href="/app/settings">
                      Business settings
                    </Link>
                  </p>
                ) : (
                  <>
                    <label>
                      Branch code *
                      <input name="code" required defaultValue={branch.code} className={input} />
                    </label>
                    <label>
                      Phone
                      <input name="phone" defaultValue={branch.phone ?? ""} className={input} />
                    </label>
                    <label>
                      Address
                      <input name="address" defaultValue={branch.address ?? ""} className={input} />
                    </label>
                  </>
                )}
              </div>
            )}
            {kind && (
              <>
                <p className="text-sm">
                  {kind === "stock" ? (
                    <>
                      First{" "}
                      <Link href="/app/catalog" className="font-semibold text-cobalt-700">
                        add medicines with barcodes
                      </Link>
                      .{" "}
                      {wholesaleStock
                        ? "Use Box or Carton for stockUnit. Enter quantity in that unit, boxes per carton in packSize (1 for a box), and cost, MRP and trade price per purchase pack in PKR."
                        : "Enter quantity in base units and cost and MRP per pack in PKR."}{" "}
                      Use YYYY-MM-DD for expiry and a unique batch per medicine.
                    </>
                  ) : (
                    <>
                      Import new {kind} only. Enter{" "}
                      {kind === "customers" ? "what customers owe you" : "what you owe suppliers"}{" "}
                      in PKR. Use 0 for no balance. Phone is optional.
                    </>
                  )}
                </p>
                <a
                  className="inline-block font-semibold text-cobalt-700"
                  download={kind + ".csv"}
                  href={"data:text/csv;charset=utf-8," + encodeURIComponent(headers + "\r\n")}
                >
                  Download CSV template ↓
                </a>
                <label className="block rounded-xl border border-dashed border-line-soft p-5">
                  CSV file * · up to 500 rows
                  <input
                    type="file"
                    accept=".csv"
                    disabled={busy}
                    className="mt-3 block w-full"
                    onChange={(e) => void read(e.target.files?.[0])}
                  />
                </label>
                {rows.length > 0 && (
                  <div className="max-h-72 overflow-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="sticky top-0 bg-cobalt-50">
                        <tr>
                          {Object.keys(rows[0]).map((k) => (
                            <th className="p-2" key={k}>
                              {k}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r, i) => (
                          <tr key={i} className="border-b border-line-soft">
                            {Object.values(r).map((v, j) => (
                              <td className="p-2" key={j}>
                                {v}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
            {step === 5 && (
              <>
                <p>
                  Finish the last sale in your old system and pause entries there. Count stock and
                  verify imported quantities and balances below. Completing setup closes opening
                  imports for this branch.
                </p>
                <label className="flex gap-2">
                  <input
                    type="checkbox"
                    checked={verified}
                    onChange={(e) => verify(e.target.checked)}
                    required
                  />{" "}
                  I have checked the stock and balances *
                </label>
              </>
            )}
            <div className="flex flex-wrap gap-3">
              {step > 0 && (
                <Button disabled={busy} variant="mist" onClick={() => change(step - 1)}>
                  Back
                </Button>
              )}
              <Button
                type="submit"
                disabled={busy || (!!kind && !rows.length) || (step === 5 && !verified)}
              >
                {busy
                  ? "Working…"
                  : kind
                    ? "Import " + rows.length + " rows"
                    : step === 5
                      ? "Complete setup"
                      : "Save & continue"}
              </Button>
              {kind && (
                <Button disabled={busy} variant="mist" onClick={() => change(step + 1)}>
                  Skip this step
                </Button>
              )}
            </div>
          </form>
        </>
      )}
      {complete && (
        <section className="surface space-y-3 p-6">
          <h2 className="font-bold">Setup complete</h2>
          <Link href="/app/pos" className={buttonClass()}>
            {status?.sales ? "Open POS" : "Make your first sale"}
          </Link>
        </section>
      )}
      {status && (
        <>
          {[status.history, status.access].map((logs, i) => (
            <section key={i} className="surface space-y-3 p-5 text-sm">
              <h2 className="font-bold">{i ? "Platform access history" : "Setup history"}</h2>
              {!logs.length && <p>No activity yet.</p>}
              {logs.map((r, j) => (
                <div
                  key={j}
                  className="flex flex-wrap justify-between gap-3 border-t border-line-soft pt-3"
                >
                  <span>
                    {r.action.split(".")[1]} {r.after.operator} {r.after.reason}{" "}
                    {r.after.count &&
                      r.after.count +
                        " rows · " +
                        (r.action === "setup.stock"
                          ? r.after.total + " units"
                          : formatPKR(BigInt(r.after.total ?? 0)))}
                  </span>
                  <time>{new Date(r.createdAt).toLocaleString()}</time>
                </div>
              ))}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
