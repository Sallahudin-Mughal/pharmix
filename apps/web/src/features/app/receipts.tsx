import Image from "next/image";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { Field } from "@/components/ui/field";
import { SearchField } from "@/components/ui/search-field";
import { success } from "@/lib/notifications";
import { selectStyle } from "../catalog/data";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fromPaisa, formatPKR } from "@pharmix/shared";
import { request, messageOf } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { EyeIcon, PrinterIcon } from "@/components/ui/icons";
import { DialogClose } from "@/components/ui/dialog-close";
import { useSession } from "./session";

type Summary = { id: string; number: string; createdAt: string; totalPaisa: number };
type Receipt = Omit<Summary, "id"> & {
  fiscalYear: string;
  customer: { name: string } | null;
  paidPaisa: number | null;
  returnedPaisa: number;
  status: string;
  prescriptionRows?: { id: string }[];
  saleReturnRows: {
    saleItemId: string;
    quantity: number;
    number: string;
    amountPaisa: number;
    refundPaisa: number;
    method: string;
  }[];
  fbrInvoiceNo: string | null;
  subtotalPaisa: number;
  discountPaisa: number;
  taxPaisa: number;
  roundOffPaisa: number;
  saleItemRows: {
    id: string;
    label: string;
    batchNo: string;
    expiry: string;
    quantity: number;
    unit: string;
    factor: number;
    unitPricePaisa: number;
    discountPaisa: number;
    taxPaisa: number;
    lineTotalPaisa: number;
  }[];
  salePaymentRows: { method: string; amountPaisa: number }[];
};
const amount = (value: number) => fromPaisa(BigInt(value));
const date = (iso: string) =>
  new Date(iso).toLocaleString("en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  });

function Paper({ receipt: r, size }: { receipt: Receipt; size: string }) {
  const { tenant, activeBranch, user } = useSession();
  const frame = useRef<HTMLIFrameElement>(null);
  const [body, setBody] = useState<HTMLElement>();
  const a4 = size === "A4";
  const width = a4 ? "180mm" : size === "58mm" ? "50mm" : "72mm";
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Retail invoice</title><style>
@page {size:${a4 ? "A4" : "auto"};margin:${a4 ? "15mm" : "0"}}
body{margin:0 auto;width:${width};padding:${a4 ? "0" : "3mm 0"};font:${a4 ? "11pt" : size === "58mm" ? "8pt" : "9pt"}/1.4 Arial,sans-serif;color:#111;overflow-wrap:anywhere;font-variant-numeric:tabular-nums}
header,footer{text-align:center}h1{font-size:1.3em;margin:0}section{border-top:1px dashed #555;margin-top:8px;padding-top:6px}
article{break-inside:avoid;margin-bottom:8px}div{display:flex;justify-content:space-between;gap:6px}strong{white-space:nowrap}
small{display:block;font-size:.9em}footer{margin-top:14px}section:last-of-type{break-inside:avoid}
@media screen{body{max-width:94%;padding:12px 0}}
</style></head><body></body></html>`;
  return (
    <>
      <iframe
        ref={frame}
        className="h-[48dvh] w-full rounded-lg border border-line-soft bg-white"
        title="Invoice preview"
        srcDoc={html}
        onLoad={() => setBody(frame.current?.contentDocument?.body)}
      />
      {body &&
        createPortal(
          <>
            <header>
              <h1>{tenant?.name}</h1>
              {activeBranch?.name}
              <br />
              {a4 ? "Retail invoice" : "Sale receipt"} · PKR
            </header>
            <section>
              <b>{r.number}</b> · FY {r.fiscalYear}
              <br />
              {date(r.createdAt)}
              <br />
              Cashier · {user?.fullName}
              <br />
              Customer · {r.customer?.name ?? "Walk-in"}
              {r.fbrInvoiceNo && <p>FBR · {r.fbrInvoiceNo}</p>}
            </section>
            <section>
              {r.saleItemRows.map((line, i) => (
                <article key={i}>
                  <b>{line.label}</b>
                  <small>
                    Batch {line.batchNo} · Exp {line.expiry.slice(0, 10)}
                  </small>
                  <div>
                    <span>
                      {line.quantity} × {amount(line.unitPricePaisa)}
                      {line.factor > 1
                        ? " (" + line.factor + " units/" + line.unit + ")"
                        : " / " + line.unit}
                    </span>
                    <strong>{amount(line.lineTotalPaisa)}</strong>
                  </div>
                  <small>
                    Discount {amount(line.discountPaisa)} · Tax {amount(line.taxPaisa)}
                  </small>
                </article>
              ))}
            </section>
            <section>
              {Object.entries({
                Subtotal: r.subtotalPaisa,
                Discount: -r.discountPaisa,
                Tax: r.taxPaisa,
                "Round-off": r.roundOffPaisa,
              }).map(([label, n]) => (
                <div key={label}>
                  {label}
                  <span>{amount(n)}</span>
                </div>
              ))}
              <div>
                <b>Total (PKR)</b>
                <strong>{amount(r.totalPaisa)}</strong>
              </div>
              {r.salePaymentRows.map((p) => (
                <div key={p.method}>
                  {p.method}
                  <span>{amount(p.amountPaisa)}</span>
                </div>
              ))}
              {r.saleReturnRows.map((note) => (
                <article key={note.number}>
                  Credit note {note.number} · {amount(note.amountPaisa)}
                  <br />
                  Refund {note.method} · {amount(note.refundPaisa)}
                </article>
              ))}
              <div>
                Net paid<span>{amount(r.paidPaisa ?? r.totalPaisa)}</span>
              </div>
              <div>
                Balance
                <span>
                  {amount(r.totalPaisa - r.returnedPaisa - (r.paidPaisa ?? r.totalPaisa))}
                </span>
              </div>
            </section>
            <footer>Thank you</footer>
          </>,
          body,
        )}
      <div className="flex justify-end">
        <Button
          leadingIcon={<PrinterIcon />}
          disabled={!body}
          onClick={() => frame.current?.contentWindow?.print()}
        >
          Print {size}
        </Button>
      </div>
    </>
  );
}

export function Receipts({
  url,
  initial,
  onReturn,
  close,
}: {
  url: string;
  initial: string;
  onReturn: () => void;
  close: () => void;
}) {
  const modal = useRef<HTMLDialogElement>(null);
  const [rows, setRows] = useState<Summary[]>();
  const [id, select] = useState(initial);
  const [receipt, setReceipt] = useState<Receipt>();
  const [query, search] = useState("");
  const [working, setWorking] = useState(false);
  const [revision, reload] = useState(0);
  const [size, setSize] = useState("80mm");
  const [error, fail] = useState("");
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(
      () =>
        request<Summary[]>(url + "/receipts?q=" + encodeURIComponent(query))
          .then((data) => {
            if (live) {
              setRows(data);
              select(data.some((r) => r.id === initial) ? initial : (data[0]?.id ?? ""));
            }
          })
          .catch((e) => {
            if (live) fail(messageOf(e, "Unable to load receipts"));
          }),
      query ? 200 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [url, initial, query]);
  useEffect(() => {
    if (!id) return;
    let live = true;
    request<Receipt>(url + "/receipts/" + id)
      .then((data) => {
        if (live) setReceipt(data);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Receipt unavailable"));
      });
    return () => {
      live = false;
    };
  }, [url, id, revision]);
  return (
    <dialog
      aria-label="Receipts"
      ref={modal}
      onCancel={(e) => {
        e.preventDefault();
        if (!working) close();
      }}
      className="m-auto w-[min(95vw,760px)] space-y-4 rounded-xl bg-white p-5 backdrop:bg-black/40"
    >
      <header className="flex items-center justify-between">
        <h2 className="text-lg font-bold">Receipts</h2>
        <DialogClose disabled={working} onClick={close} />
      </header>
      <SearchField
        placeholder="Search your receipts by invoice number"
        maxLength={100}
        disabled={working}
        value={query}
        onChange={(e) => {
          search(e.target.value);
          setRows(undefined);
          setReceipt(undefined);
          select("");
          fail("");
        }}
      />
      {error && <p role="alert">{error}</p>}
      {rows?.length === 0 ? (
        <p>No matching receipts for your account at this branch.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <label className="min-w-0 flex-1 text-xs">
              Latest 20 matching sales
              <select
                className="mt-1 block h-10 w-full rounded-lg border border-line-soft px-2"
                disabled={working}
                value={id}
                onChange={(e) => {
                  setReceipt(undefined);
                  fail("");
                  select(e.target.value);
                }}
              >
                {rows?.map((row) => (
                  <option key={row.id} value={row.id}>
                    {row.number} · {date(row.createdAt)} · {formatPKR(BigInt(row.totalPaisa))}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs">
              Paper size
              <select
                className="mt-1 block h-10 rounded-lg border border-line-soft px-2"
                value={size}
                onChange={(e) => setSize(e.target.value)}
              >
                {["58mm", "80mm", "A4"].map((v) => (
                  <option key={v}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          {receipt ? (
            <>
              <ReceiptActions
                key={id}
                url={url}
                id={id}
                receipt={receipt}
                working={working}
                setWorking={setWorking}
                reload={() => reload((v) => v + 1)}
                onReturn={onReturn}
              />
              <Paper key={size} size={size} receipt={receipt} />
            </>
          ) : (
            !error && <LoadingSkeleton label="Loading receipt" variant="form" rows={4} />
          )}
        </>
      )}
    </dialog>
  );
}

function ReceiptActions({
  url,
  id,
  receipt,
  reload,
  onReturn,
  working,
  setWorking,
}: {
  url: string;
  id: string;
  receipt: Receipt;
  reload: () => void;
  onReturn: () => void;
  working: boolean;
  setWorking: (v: boolean) => void;
}) {
  const [error, fail] = useState("");
  const [preview, view] = useState("");
  const [result, setResult] = useState("");
  const key = useRef("");
  const lines = receipt.saleItemRows
    .map((line) => ({
      ...line,
      left:
        line.quantity -
        receipt.saleReturnRows
          .filter((r) => r.saleItemId === line.id)
          .reduce((n, r) => n + r.quantity, 0),
    }))
    .filter((l) => l.left > 0);
  const [item, setItem] = useState(lines[0]?.id);
  const selected = lines.find((l) => l.id === item) ?? lines[0];
  async function run(action: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    fail("");
    setResult("");
    try {
      await action();
    } catch (e) {
      fail(messageOf(e, "Action failed"));
    } finally {
      setWorking(false);
    }
  }
  async function refund(data: FormData) {
    const body = {
      saleId: id,
      saleItemId: selected.id,
      quantity: Number(data.get("quantity")),
      method: data.get("method"),
      reason: data.get("reason"),
    };
    if (
      !window.confirm(
        "Return " +
          body.quantity +
          " base units of " +
          selected.label +
          " to batch " +
          selected.batchNo +
          " and post a credit note?",
      )
    )
      return;
    key.current ||= crypto.randomUUID();
    const note = await request<{ number: string; amountPaisa: number; refundPaisa: number }>(
      url + "/returns",
      { body: { ...body, requestId: key.current } },
    );
    key.current = "";
    const message =
      note.number +
      " · Credit Rs " +
      amount(note.amountPaisa) +
      " · Refund Rs " +
      amount(note.refundPaisa);
    success(message);
    setResult(message);
    onReturn();
    reload();
  }
  return (
    <fieldset disabled={working} className="space-y-3">
      {error && (
        <p role="alert" className="text-danger-500">
          {error}
        </p>
      )}
      {result && (
        <p role="status" className="font-semibold">
          {result}
        </p>
      )}
      <details className="rounded-lg border border-line-soft p-3">
        <summary className="cursor-pointer font-semibold">Return / refund</summary>
        {selected ? (
          <form
            className="mt-3 grid gap-3 sm:grid-cols-2"
            onChange={() => {
              key.current = "";
            }}
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              void run(() => refund(data));
            }}
          >
            <label className="sm:col-span-2">
              Medicine and original batch
              <select
                value={selected.id}
                className={selectStyle}
                onChange={(e) => setItem(e.target.value)}
              >
                {lines.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.label} · {l.batchNo} · {l.left} units left
                  </option>
                ))}
              </select>
            </label>
            <Field
              key={selected.id + selected.left}
              name="quantity"
              label={"Base units (1 " + selected.unit + " = " + selected.factor + ")"}
              type="number"
              defaultValue="1"
              min={1}
              max={selected.left}
              required
            />
            <label>
              Refund method
              <select name="method" className={selectStyle}>
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="WALLET">Mobile wallet</option>
              </select>
            </label>
            <Field name="reason" label="Reason" required maxLength={200} />
            <Button className="self-end" type="submit">
              Post credit note
            </Button>
            <p className="text-xs sm:col-span-2">
              Unpaid balance is reduced first. Settle any remaining refund via the selected method.
            </p>
          </form>
        ) : (
          <p>All items returned.</p>
        )}
      </details>
      {receipt.prescriptionRows && (
        <details className="rounded-lg border border-line-soft p-3">
          <summary className="cursor-pointer font-semibold">
            Prescriptions ({receipt.prescriptionRows.length})
          </summary>
          <form
            className="my-3 flex flex-wrap items-end gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const body = new FormData(form);
              void run(async () => {
                const file = body.get("image");
                if (!(file instanceof File) || file.size > 5242880)
                  throw Error("Choose an image up to 5 MB");
                await request(url + "/receipts/" + id + "/prescriptions", {
                  body,
                  timeoutMs: 30000,
                });
                form.reset();
                success("Prescription saved");
                setResult("Prescription saved");
                reload();
              });
            }}
          >
            <label className="min-w-0 text-xs">
              JPEG or PNG · up to 5 MB *
              <input
                type="file"
                className="block max-w-full py-2"
                name="image"
                accept="image/png,image/jpeg"
                required
              />
            </label>
            <Button type="submit">Upload</Button>
          </form>
          {receipt.prescriptionRows.map((rx, i) => (
            <Button
              variant="mist"
              key={rx.id}
              size="sm"
              onClick={() =>
                void run(async () => {
                  const file = await request<{ image: string }>(url + "/prescriptions/" + rx.id);
                  view(file.image);
                })
              }
            >
              <EyeIcon /> View {i + 1}
            </Button>
          ))}
          {preview && (
            <>
              <Button variant="ghost" onClick={() => view("")}>
                Hide image
              </Button>
              <Image
                unoptimized
                src={"data:image/jpeg;base64," + preview}
                alt="Uploaded prescription"
                width={1200}
                height={1600}
                className="h-auto w-full"
              />
            </>
          )}
        </details>
      )}
    </fieldset>
  );
}
