import { useState, useEffect, useMemo, useRef, type ReactNode } from "react";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { formatPKR, toPaisa } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog-close";
import { Field } from "@/components/ui/field";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { messageOf, request } from "@/lib/api";
import { success } from "@/lib/notifications";
import { selectStyle } from "../catalog/data";
import { useSession } from "./session";

export type Customer = { id: string; name: string; phone: string; filerStatus: string };
type Account = {
  duePaisa: number;
  invoices: { id: string; number: string; days: number; duePaisa: number }[];
  entries: {
    id: string;
    type: string;
    createdAt: string;
    debitPaisa: number;
    creditPaisa: number;
  }[];
};
type Shift = {
  id: string;
  openedAt: string;
  closedAt: string | null;
  openingPaisa: number;
  countedPaisa: number | null;
  report: {
    bills: number;
    salesPaisa: number;
    returnsPaisa: number;
    expectedPaisa: number;
    methods: { method: string; sales: number; recoveries: number; returned: number; net: number }[];
  };
};
type Report = { active: Shift | null; history: Shift[] };
const money = (n: number) => formatPKR(BigInt(n));
const date = (iso: string) =>
  new Date(iso).toLocaleString("en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  });
const rupees = (form: FormData) => Number(toPaisa(String(form.get("amount"))));
function WindowPanel({
  title,
  close,
  busy,
  children,
}: {
  title: string;
  close: () => void;
  busy: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
      aria-label={title}
      className="m-auto max-h-[90dvh] w-[min(94vw,670px)] rounded-2xl bg-white p-5 shadow-xl backdrop:bg-black/40"
    >
      <header className="mb-4 flex items-center justify-between">
        <h2 className="text-lg font-bold">{title}</h2>
        <DialogClose disabled={busy} onClick={close} />
      </header>
      <fieldset disabled={busy} className="min-w-0 space-y-4">
        {children}
      </fieldset>
    </dialog>
  );
}

export function Customers({
  url,
  initial,
  choose,
  close,
}: {
  url: string;
  initial?: string;
  choose: (c?: Customer) => void;
  close: () => void;
}) {
  const [rows, setRows] = useState<Customer[]>();
  const { query, search, term } = useLocalSearch();
  const matches = useMemo(
    () => (rows ?? []).filter((c) => (c.name + " " + c.phone).toLowerCase().includes(term)),
    [rows, term],
  );
  const [selected, select] = useState(initial);
  const [adding, add] = useState(false);
  const [account, setAccount] = useState<Account>();
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [revision, reload] = useState(0);
  const key = useRef("");
  const active = rows?.find((c) => c.id === selected);
  useEffect(() => {
    let live = true;
    request<Customer[]>(url + "/customers")
      .then((r) => {
        if (live) setRows(r);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Customer list unavailable"));
      });
    return () => {
      live = false;
    };
  }, [url]);
  useEffect(() => {
    if (!selected) return;
    let live = true;
    request<Account>(url + "/customers/" + selected)
      .then((r) => {
        if (live) setAccount(r);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Ledger unavailable"));
      });
    return () => {
      live = false;
    };
  }, [selected, url, revision]);
  async function submit(form: FormData) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      if (adding) {
        const c = await request<Customer>(url + "/customers", { body: Object.fromEntries(form) });
        setRows((prev) => [c, ...(prev ?? [])]);
        search("");
        setAccount(undefined);
        select(c.id);
        add(false);
        success("Customer added");
      } else {
        key.current ||= crypto.randomUUID();
        await request(url + "/collect", {
          body: {
            customerId: selected,
            saleId: form.get("invoice") || undefined,
            amountPaisa: rupees(form),
            method: form.get("method"),
            requestId: key.current,
          },
        });
        key.current = "";
        setAccount(undefined);
        reload((v) => v + 1);
        success("Payment recorded");
      }
    } catch (e) {
      fail(messageOf(e, "Could not save"));
    } finally {
      lock(false);
    }
  }
  return (
    <WindowPanel title="Retail customers" busy={busy} close={close}>
      <div className="flex flex-wrap gap-2">
        <Button variant="mist" onClick={() => choose()}>
          Walk-in
        </Button>
        <Button
          variant="mist"
          onClick={() => {
            add(!adding);
            fail("");
            key.current = "";
          }}
        >
          {adding ? "Back to customers" : "+ New customer"}
        </Button>
      </div>
      {error && (
        <p role="alert" className="text-danger-500">
          {error}
        </p>
      )}
      {adding ? (
        <form
          className="grid gap-4 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            void submit(new FormData(e.currentTarget));
          }}
        >
          <Field label="Customer name" name="name" required maxLength={120} />
          <Field label="Phone" name="phone" maxLength={40} />
          <Field label="NTN" name="ntn" maxLength={40} />
          <Field label="STRN" name="strn" maxLength={40} />
          <label>
            Tax status
            <select className={selectStyle} name="filerStatus">
              <option value="UNREGISTERED">Unregistered</option>
              <option value="FILER">Filer</option>
              <option value="NON_FILER">Non-filer</option>
            </select>
          </label>
          <Button type="submit" className="self-end">
            Save customer
          </Button>
        </form>
      ) : (
        <>
          <SearchField
            placeholder="Search by name or phone"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <div className="max-h-36 overflow-auto">
            {!rows && !error && <LoadingSkeleton label="Loading customers" columns={2} rows={2} />}
            {rows?.length === 0 && <p>No customers yet.</p>}
            {matches.map((c) => (
              <button
                key={c.id}
                className="flex w-full justify-between gap-2 rounded-lg p-2 text-left hover:bg-ivory-100 aria-pressed:bg-cobalt-50"
                aria-pressed={c.id === selected}
                onClick={() => {
                  if (c.id !== selected) {
                    setAccount(undefined);
                    select(c.id);
                    key.current = "";
                    fail("");
                  }
                }}
              >
                {c.name}
                <span>{c.phone}</span>
              </button>
            ))}
          </div>
          {active && !account && !error && (
            <LoadingSkeleton label="Loading customer ledger" columns={3} rows={2} />
          )}
          {active && account && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <strong>{active.name}</strong>
                  <p>Branch balance · {money(account.duePaisa)}</p>
                </div>
                <Button onClick={() => choose(active)}>Use for sale</Button>
              </div>
              {account.duePaisa > 0 && (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                    {[0, 30, 60, 90].map((min) => (
                      <div key={min} className="rounded-lg bg-ivory-100 p-2">
                        {min === 90 ? "90+" : min + "–" + (min + 29)} days
                        <strong className="block">
                          {money(
                            account.invoices
                              .filter((i) => i.days >= min && (min === 90 || i.days < min + 30))
                              .reduce((n, i) => n + i.duePaisa, 0),
                          )}
                        </strong>
                      </div>
                    ))}
                  </div>
                  <form
                    className="grid gap-3 sm:grid-cols-2"
                    onChange={() => {
                      key.current = "";
                    }}
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submit(new FormData(e.currentTarget));
                    }}
                  >
                    <label className="sm:col-span-2">
                      Apply payment to
                      <select name="invoice" className={selectStyle}>
                        <option value="">Oldest invoices first</option>
                        {account.invoices.map((i) => (
                          <option key={i.id} value={i.id}>
                            {i.number} · {money(i.duePaisa)} · {i.days} days
                          </option>
                        ))}
                      </select>
                    </label>
                    <Field
                      name="amount"
                      label="Amount (Rs)"
                      type="number"
                      required
                      min="0.01"
                      step="0.01"
                      max={account.duePaisa / 100}
                    />
                    <label>
                      Method
                      <select className={selectStyle} name="method">
                        <option value="CASH">Cash</option>
                        <option value="CARD">Card</option>
                        <option value="WALLET">Mobile wallet</option>
                      </select>
                    </label>
                    <Button type="submit">Record payment</Button>
                  </form>
                </>
              )}
              <details>
                <summary className="cursor-pointer font-semibold">
                  Ledger · latest 100 entries
                </summary>
                <div className="overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr>
                        <th>Date</th>
                        <th>Entry</th>
                        <th>Debit</th>
                        <th>Credit</th>
                      </tr>
                    </thead>
                    <tbody>
                      {account.entries.map((e) => (
                        <tr key={e.id}>
                          <td className="py-2">{date(e.createdAt)}</td>
                          <td>{e.type}</td>
                          <td>{money(e.debitPaisa)}</td>
                          <td>{money(e.creditPaisa)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            </>
          )}
        </>
      )}
    </WindowPanel>
  );
}

function Summary({ shift: s }: { shift: Shift }) {
  const r = s.report;
  return (
    <div className="space-y-2 rounded-xl bg-ivory-100 p-4 text-sm">
      <p>
        Opened {date(s.openedAt)} · Float {money(s.openingPaisa)}
      </p>
      <p>
        {r.bills} bills · Sales {money(r.salesPaisa)} · Returns {money(r.returnsPaisa)}
      </p>
      <div className="overflow-auto">
        <table className="w-full text-right text-xs">
          <thead>
            <tr>
              <th className="text-left">Method</th>
              <th>Sale paid</th>
              <th>Collected</th>
              <th>Refund</th>
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            {r.methods.map((m) => (
              <tr key={m.method}>
                <td className="py-2 text-left">{m.method}</td>
                {[m.sales, m.recoveries, m.returned, m.net].map((v, i) => (
                  <td key={i} className="whitespace-nowrap pl-2">
                    {money(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <strong>Expected cash · {money(r.expectedPaisa)}</strong>
      {s.countedPaisa !== null && (
        <p>
          Counted {money(s.countedPaisa)} · Difference {money(s.countedPaisa - r.expectedPaisa)}
        </p>
      )}
    </div>
  );
}
export function Shifts({ url, close }: { url: string; close: () => void }) {
  const { user, activeBranch } = useSession();
  const [data, set] = useState<Report>();
  const [busy, lock] = useState(false);
  const [error, fail] = useState("");
  const [amount, change] = useState("");
  useEffect(() => {
    let live = true;
    request<Report>(url + "/shifts")
      .then((r) => {
        if (live) set(r);
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Shift unavailable"));
      });
    return () => {
      live = false;
    };
  }, [url]);
  const active = data?.active;
  async function submit(form: FormData) {
    if (busy) return;
    lock(true);
    fail("");
    try {
      const value = rupees(form);
      const body = active
        ? { action: "close", shiftId: active.id, countedPaisa: value }
        : { action: "open", openingPaisa: value };
      const next = await request<Report>(url + "/shifts", { body });
      set(next);
      change("");
      success(active ? "Shift closed" : "Shift opened");
    } catch (e) {
      fail(messageOf(e, "Could not update shift"));
    } finally {
      lock(false);
    }
  }
  return (
    <WindowPanel title="Cashier shift" close={close} busy={busy}>
      <p>
        {activeBranch?.name} · {user?.fullName}
      </p>
      {error && (
        <p role="alert" className="text-danger-500">
          {error}
        </p>
      )}
      {!data && !error && <LoadingSkeleton label="Loading cashier shift" variant="form" rows={2} />}
      {data && (
        <>
          {active ? (
            <Summary shift={active} />
          ) : (
            <p>
              No open shift. Set opening cash here or the first transaction starts a shift at Rs 0.
            </p>
          )}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void submit(new FormData(e.currentTarget));
            }}
          >
            <Field
              label={active ? "Counted cash (Rs)" : "Opening cash (Rs)"}
              type="number"
              name="amount"
              min="0"
              step="0.01"
              required
              value={amount}
              onChange={(e) => change(e.target.value)}
            />
            {active && /^\d+(\.\d{1,2})?$/.test(amount) && amount.length < 14 && (
              <p>Difference · {formatPKR(toPaisa(amount) - BigInt(active.report.expectedPaisa))}</p>
            )}
            <Button type="submit">{active ? "Close shift & save report" : "Open shift"}</Button>
          </form>
          <h3 className="font-bold">Recent closing reports</h3>
          {data.history.map((s, i) => (
            <details key={s.id} open={i === 0 && !active}>
              <summary className="cursor-pointer py-2">
                {date(s.closedAt!)} · {money(s.countedPaisa!)}
              </summary>
              <Summary shift={s} />
            </details>
          ))}
        </>
      )}
    </WindowPanel>
  );
}
