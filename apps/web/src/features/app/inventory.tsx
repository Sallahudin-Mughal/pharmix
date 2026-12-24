"use client";
import { useState, useEffect, useMemo } from "react";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { EyeIcon } from "@/components/ui/icons";
import { Field } from "@/components/ui/field";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import { request, messageOf } from "@/lib/api";
import { success } from "@/lib/notifications";
import { useSession } from "../app/session";
import { formatWholesaleBoxes, wholesaleBoxFactor } from "@pharmix/shared";
import { PurchaseDialog as Dialog } from "../purchasing/purchase-dialog";
import { labelStyle, selectStyle } from "../catalog/data";

type Batch = {
  id: string;
  batchNo: string;
  expiry: string;
  days: number;
  quantity: number;
  ledger: number;
};
type Medicine = {
  id: string;
  brand: string;
  strength: string;
  form: string;
  generic: string;
  formula: string | null;
  unit: string;
  units?: { name: string; factor: number }[];
  barcode: string | null;
  level: number;
  low: boolean;
  available: number;
  batches: Batch[];
};
type Count = {
  id: string;
  batchId: string;
  kind: string;
  reason: string;
  expected: number;
  counted: number;
  status: string;
  createdAt: string;
};
type Snapshot = {
  date: string;
  medicines: Medicine[];
  adjustments: Count[];
  exceptions: { id: string; batchId: string; kind: string; detail: string }[];
};
type Movement = {
  id: string;
  quantity: number;
  type: string;
  createdAt: string;
  toBranchId: string | null;
  documentId: string;
};
type Action =
  | { type: "level" | "pick"; medicine: Medicine }
  | { type: "count" | "history"; medicine: Medicine; batch: Batch };
const tabs = ["Stock", "Physical count", "Reviews", "Exceptions"] as const;
type Tab = (typeof tabs)[number];
const title = (m: Medicine) => [m.brand, m.strength, m.form].join(" ");
const sellable = (b: Batch) => b.days > 0 && b.quantity > 0 && b.quantity === b.ledger;
const near = (b: Batch, limit: number) => b.quantity > 0 && b.days > 0 && b.days <= limit;
export function Inventory() {
  const { activeBranch } = useSession();
  return activeBranch ? (
    <Stock key={activeBranch.id} branch={activeBranch.id} name={activeBranch.name} />
  ) : (
    <p>Select a working branch to view stock.</p>
  );
}
function Stock({ branch, name }: { branch: string; name: string }) {
  const { can, tenant } = useSession();
  const wholesale = tenant?.businessType === "WHOLESALE";
  const boxFactor = (m: Medicine) => wholesaleBoxFactor(m.unit, m.units);
  const displayStock = (quantity: number, m: Medicine) =>
    wholesale ? formatWholesaleBoxes(quantity, boxFactor(m)) : String(quantity);
  const adjust = can("stock.adjust"),
    approve = can("stock.approve");
  const url = "/inventory/" + branch;
  const [data, setData] = useState<Snapshot>();
  const [rev, refresh] = useState(0);
  const [tab, setTab] = useState<Tab>("Stock");
  const { query, search, term } = useLocalSearch();
  const [filter, setFilter] = useState("all");
  const [limit, setLimit] = useState(30);
  const [action, setAction] = useState<Action>();
  const [error, fail] = useState("");
  const [busy, lock] = useState(false);
  const [history, setHistory] = useState<Movement[]>();
  const [picks, setPicks] = useState<{ batchId: string; quantity: number }[]>();
  useEffect(() => {
    let active = true;
    request<Snapshot>(url)
      .then((v) => {
        if (active) setData(v);
      })
      .catch((e) => {
        if (active) fail(messageOf(e, "Unable to load stock"));
      });
    return () => {
      active = false;
    };
  }, [url, rev]);
  function close() {
    setAction(undefined);
    fail("");
    setPicks(undefined);
    setHistory(undefined);
  }
  function reload() {
    close();
    setData(undefined);
    refresh((v) => v + 1);
  }
  async function save(path: string, body: object, message: string) {
    lock(true);
    fail("");
    try {
      const result = await request<{ status?: string }>(url + "/" + path, { body });
      reload();
      if (result.status === "STALE") {
        setTab("Exceptions");
        fail("Stock changed. Review the exception and recount this batch.");
      } else success(message);
    } catch (e) {
      fail(messageOf(e, "Unable to update inventory"));
    } finally {
      lock(false);
    }
  }
  async function showHistory(medicine: Medicine, batch: Batch) {
    fail("");
    setAction({ type: "history", medicine, batch });
    lock(true);
    try {
      setHistory(await request<Movement[]>(url + "/movements/" + batch.id));
    } catch (e) {
      fail(messageOf(e, "Unable to load movements"));
    } finally {
      lock(false);
    }
  }
  async function submit(f: FormData) {
    if (!action) return;
    const medicineId = action.medicine.id;
    const factor = wholesale ? boxFactor(action.medicine) : 1;
    const quantity = Number(f.get("value"));
    const value = factor ? quantity * factor : NaN;
    if (
      action.type !== "history" &&
      (!Number.isInteger(value) || value < 0 || value > 2147483647)
    ) {
      fail(
        factor ? "Enter a valid stock quantity." : "Set up the Box conversion in Medicines first.",
      );
      return;
    }
    switch (action.type) {
      case "history":
        return close();
      case "level":
        return save("levels", { medicineId, level: value }, "Reorder level saved");
      case "count":
        return save(
          "counts",
          {
            batchId: action.batch.id,
            expected: action.batch.quantity,
            counted: value,
            kind: f.get("kind"),
            reason: f.get("reason"),
          },
          "Stock count submitted for review",
        );
      case "pick":
        setPicks(undefined);
        fail("");
        lock(true);
        try {
          setPicks(
            await request(
              url + "/fefo?" + new URLSearchParams({ medicineId, quantity: String(value) }),
            ),
          );
        } catch (e) {
          fail(messageOf(e, "Unable to select batches"));
        } finally {
          lock(false);
        }
    }
  }
  const shown = useMemo(() => {
    if (!data) return [];
    return data.medicines.flatMap((m) => {
      const match = [title(m), m.generic, m.formula, m.barcode]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(term);
      if (filter === "low" && !m.low) return [];
      const batches = m.batches.filter(
        (b) =>
          (match || b.batchNo.toLowerCase().includes(term)) &&
          (filter === "near"
            ? near(b, limit)
            : filter === "expired"
              ? b.days <= 0 && b.quantity > 0
              : filter === "issues"
                ? b.quantity !== b.ledger || b.quantity < 0
                : true),
      );
      if (
        !batches.length &&
        (!match || m.batches.length || tab === "Physical count" || !["all", "low"].includes(filter))
      )
        return [];
      return [{ m, batches }];
    });
  }, [data, term, filter, limit, tab]);

  if (!data)
    return error ? (
      <div>
        <Alert tone="danger">{error}</Alert>
        <Button onClick={reload}>Retry</Button>
      </div>
    ) : (
      <LoadingSkeleton label="Loading stock" toolbar columns={6} />
    );
  const all = data.medicines.flatMap((m) => m.batches);
  const labels = new Map(
    data.medicines.flatMap((m) =>
      m.batches.map((b) => [b.id, title(m) + " Â· " + b.batchNo] as const),
    ),
  );
  const medicineByBatch = new Map(
    data.medicines.flatMap((m) => m.batches.map((b) => [b.id, m] as const)),
  );
  const countLabel = (id: string, quantity: number) => {
    const medicine = medicineByBatch.get(id);
    return medicine ? displayStock(quantity, medicine) : String(quantity);
  };
  const pending = new Set(
    data.adjustments.filter((r) => r.status === "PENDING").map((r) => r.batchId),
  );
  const flags =
    data.exceptions.length + all.filter((b) => b.quantity < 0 || b.quantity !== b.ledger).length;
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1 font-extrabold">Inventory</h1>
          <p className="text-small text-charcoal-600">
            {name} · {data.date} · {wholesale ? "Stock in boxes" : "Stock in packs (base units)"}
          </p>
        </div>
        <Button variant="mist" onClick={reload}>
          Refresh
        </Button>
      </header>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          ["all", "Medicines", data.medicines.length, "bg-cobalt-50 text-cobalt-700"],
          [
            "low",
            "Low stock",
            data.medicines.filter((m) => m.low).length,
            "bg-warning-50 text-warning-500",
          ],
          [
            "near",
            "Expiring in " + limit + " days",
            all.filter((b) => near(b, limit)).length,
            "bg-warning-50 text-warning-500",
          ],
          [
            "expired",
            "Expired batches",
            all.filter((b) => b.days <= 0 && b.quantity > 0).length,
            "bg-danger-50 text-danger-500",
          ],
        ].map(([key, label, count, tone]) => (
          <button
            type="button"
            key={key}
            className={
              "rounded-xl p-4 text-left " +
              tone +
              (filter === key && tab === "Stock" ? " ring-2 ring-cobalt-500" : "")
            }
            onClick={() => {
              setTab("Stock");
              setFilter(String(key));
              search("");
              fail("");
            }}
          >
            <span className="block text-small font-semibold">{label}</span>
            <strong className="text-2xl">{count}</strong>
          </button>
        ))}
      </div>
      <nav aria-label="Inventory" className="flex flex-wrap gap-2">
        {tabs
          .filter((t) => t === "Stock" || (t === "Exceptions" ? approve : adjust))
          .map((t) => (
            <Button
              key={t}
              variant={tab === t ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={tab === t}
              onClick={() => {
                setTab(t);
                setFilter("all");
                search("");
                fail("");
              }}
            >
              {t}
              {t === "Reviews"
                ? " (" + pending.size + ")"
                : t === "Exceptions"
                  ? " (" + flags + ")"
                  : ""}
            </Button>
          ))}
      </nav>
      {error && !action && <Alert tone="danger">{error}</Alert>}

      {(tab === "Stock" || tab === "Physical count") && (
        <>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto_auto]">
            <SearchField
              label="Search stock"
              placeholder="Brand, generic, salt/formula, barcode or batch"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            <label className={labelStyle}>
              Stock filter
              <select
                className={selectStyle}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              >
                <option value="all">All stock</option>
                <option value="low">Low stock</option>
                <option value="near">Near expiry</option>
                <option value="expired">Expired</option>
                <option value="issues">Stock discrepancies</option>
              </select>
            </label>
            <label className={labelStyle}>
              Expiry window
              <select
                className={selectStyle}
                value={limit}
                onChange={(e) => setLimit(Number(e.target.value))}
              >
                {[30, 60, 90].map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </label>
          </div>
          {tab === "Physical count" && (
            <p>
              Enter the actual number of {wholesale ? "boxes" : "packs (base units)"} in each batch.
              Stock changes only after approval.
            </p>
          )}
          {!shown.length && (
            <p className="surface p-6">
              {data.medicines.length
                ? "No matching batches."
                : "No medicines yet. Add medicines in the catalog and receive stock in Stocks."}
            </p>
          )}
          {shown.map(({ m, batches }) => (
            <section key={m.id} className="surface min-w-0 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 p-5">
                <div>
                  <h2 className="font-bold">
                    {title(m)} {m.low && <Badge tone="warning">Low stock</Badge>}
                  </h2>
                  <p className="text-small text-charcoal-600">
                    {m.generic} · Available {displayStock(m.available, m)}
                    {!wholesale && ` (${m.unit})`} · Reorder at {displayStock(m.level, m)}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {adjust && (
                    <Button
                      variant="mist"
                      size="sm"
                      onClick={() => setAction({ type: "level", medicine: m })}
                    >
                      Reorder level
                    </Button>
                  )}
                  {m.available > 0 && (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => setAction({ type: "pick", medicine: m })}
                    >
                      Preview FEFO
                    </Button>
                  )}
                </div>
              </div>
              {batches.length > 0 ? (
                <div className="overflow-x-auto">
                  <table
                    className="w-full whitespace-nowrap text-left text-small"
                    aria-label={title(m)}
                  >
                    <thead className="bg-ivory-100">
                      <tr>
                        {["Batch", "Expiry", "On hand", "Ledger", "Status", "Actions"].map((h) => (
                          <th className="px-4 py-3" key={h}>
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {batches.map((b) => (
                        <tr key={b.id} className="border-t border-line-soft">
                          <td className="px-4 py-3">{b.batchNo}</td>
                          <td className="px-4 py-3">{b.expiry.slice(0, 10)}</td>
                          <td className="px-4 py-3">{displayStock(b.quantity, m)}</td>
                          <td className="px-4 py-3">{displayStock(b.ledger, m)}</td>
                          <td className="px-4 py-3">
                            {b.quantity !== b.ledger || b.quantity < 0 ? (
                              <Badge tone="danger">Check stock</Badge>
                            ) : b.days <= 0 ? (
                              <Badge tone="danger">Expired</Badge>
                            ) : !b.quantity ? (
                              <Badge>Empty</Badge>
                            ) : near(b, limit) ? (
                              <Badge tone="warning">{b.days} days left</Badge>
                            ) : (
                              <Badge tone="success">Available</Badge>
                            )}
                            {b.id === m.batches.find(sellable)?.id && (
                              <Badge tone="cobalt">First expiry</Badge>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="size-11 p-0"
                              aria-label={`View stock history for ${b.batchNo}`}
                              title="View stock history"
                              onClick={() => showHistory(m, b)}
                            >
                              <EyeIcon />
                            </Button>
                            {adjust && (
                              <Button
                                variant="mist"
                                size="sm"
                                disabled={pending.has(b.id)}
                                onClick={() => setAction({ type: "count", medicine: m, batch: b })}
                              >
                                {pending.has(b.id) ? "Pending" : "Count"}
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="px-5 pb-4 text-small">No batches received at this branch.</p>
              )}
            </section>
          ))}
        </>
      )}
      {tab === "Reviews" && (
        <>
          {!data.adjustments.length && <p>No counts submitted.</p>}
          {data.adjustments.map((r) => (
            <article key={r.id} className="surface space-y-2 p-5">
              <h2 className="font-bold">
                {labels.get(r.batchId)}{" "}
                <Badge
                  tone={
                    r.status === "PENDING"
                      ? "warning"
                      : r.status === "APPROVED"
                        ? "success"
                        : "danger"
                  }
                >
                  {r.status}
                </Badge>
              </h2>
              <p>
                {r.createdAt.slice(0, 10)} · {r.kind} · Recorded {countLabel(r.batchId, r.expected)}{" "}
                · Counted {countLabel(r.batchId, r.counted)}
              </p>
              <p className="break-words text-small">{r.reason}</p>
              {approve && r.status === "PENDING" && (
                <div className="flex gap-2">
                  {[true, false].map((yes) => (
                    <Button
                      key={String(yes)}
                      variant={yes ? "primary" : "ghost"}
                      onClick={() =>
                        save(
                          "review",
                          { id: r.id, approve: yes },
                          yes ? "Count approved" : "Count rejected",
                        )
                      }
                    >
                      {yes ? "Approve" : "Reject"}
                    </Button>
                  ))}
                </div>
              )}
            </article>
          ))}
        </>
      )}
      {tab === "Exceptions" && (
        <>
          {!flags && <p>No open exceptions.</p>}
          {all.some((b) => b.quantity !== b.ledger || b.quantity < 0) && (
            <Button
              variant="mist"
              leadingIcon={<EyeIcon />}
              onClick={() => {
                setFilter("issues");
                setTab("Stock");
              }}
            >
              View stock discrepancies
            </Button>
          )}
          {data.exceptions.map((e) => (
            <article key={e.id} className="surface space-y-3 p-5">
              <h2 className="font-bold">
                {labels.get(e.batchId)} <Badge tone="danger">{e.kind}</Badge>
              </h2>
              <p>{e.detail}</p>
              <Button
                size="sm"
                onClick={() => save("acknowledge", { id: e.id }, "Exception reviewed")}
              >
                Mark reviewed
              </Button>
            </article>
          ))}
        </>
      )}

      {action && (
        <Dialog
          title={
            {
              count: "Physical count",
              pick: "FEFO preview",
              level: "Reorder level",
              history: "Movement ledger",
            }[action.type]
          }
          submitLabel={
            {
              count: "Submit for review",
              pick: "Select batches",
              level: "Save level",
              history: "Done",
            }[action.type]
          }
          busy={busy}
          error={error}
          onClose={close}
          onSubmit={submit}
        >
          <p className="font-semibold">
            {title(action.medicine)} · {wholesale ? "Box" : action.medicine.unit}{" "}
            {"batch" in action && " Â· " + action.batch.batchNo}
          </p>
          {action.type === "history" && (
            <>
              <p>
                On hand {displayStock(action.batch.quantity, action.medicine)} · Ledger{" "}
                {displayStock(action.batch.ledger, action.medicine)}
              </p>
              {history?.map((h) => (
                <div key={h.id} className="border-t border-line-soft pt-2">
                  <p>
                    {new Date(h.createdAt).toLocaleString("en-PK", { timeZone: "Asia/Karachi" })} Â·{" "}
                    {h.type} Â· {h.toBranchId === branch ? "+" : "âˆ’"}
                    {displayStock(h.quantity, action.medicine)}
                  </p>
                  <p className="break-all text-small text-charcoal-600">{h.documentId}</p>
                </div>
              ))}
            </>
          )}
          {action.type === "level" && (
            <Field
              name="value"
              label={
                wholesale
                  ? "Alert at or below this many boxes"
                  : "Alert at or below this many units"
              }
              type="number"
              min={0}
              max={2147483647}
              defaultValue={
                wholesale
                  ? Math.floor(action.medicine.level / (boxFactor(action.medicine) ?? 1))
                  : action.medicine.level
              }
              required
            />
          )}
          {action.type === "pick" && (
            <>
              <Field
                name="value"
                label={wholesale ? "Boxes needed" : "Units needed"}
                type="number"
                min={1}
                required
                onChange={() => setPicks(undefined)}
              />
              <p className="text-small">
                Preview only. Expired batches are excluded and stock is unchanged.
              </p>
              {picks?.map((p) => {
                const b = action.medicine.batches.find((b) => b.id === p.batchId);
                return (
                  <p key={p.batchId}>
                    {b?.batchNo} · {b?.expiry.slice(0, 10)} ·{" "}
                    {displayStock(p.quantity, action.medicine)}
                    {!wholesale && " units"}
                  </p>
                );
              })}
            </>
          )}
          {action.type === "count" && (
            <>
              <p>Recorded quantity: {displayStock(action.batch.quantity, action.medicine)}</p>
              <label className={labelStyle}>
                Adjustment type
                <select name="kind" className={selectStyle}>
                  <option value="COUNT">Count correction</option>
                  <option value="DAMAGE">Damage</option>
                  <option value="LOSS">Loss</option>
                </select>
              </label>
              <Field
                name="value"
                label={wholesale ? "Actual boxes remaining" : "Actual units remaining"}
                type="number"
                min={0}
                max={2147483647}
                required
              />
              <Field name="reason" label="Reason" maxLength={240} required />
            </>
          )}
        </Dialog>
      )}
    </fieldset>
  );
}
