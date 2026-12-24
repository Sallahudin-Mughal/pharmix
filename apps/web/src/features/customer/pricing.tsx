"use client";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { formatPKR, wholesaleBoxFactor } from "@pharmix/shared";
import { Button } from "@/components/ui/button";
import { PencilIcon } from "@/components/ui/icons";
import { Field, RequiredMark } from "@/components/ui/field";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { Alert } from "@/components/ui/alert";
import { request, messageOf } from "@/lib/api";
import { success } from "@/lib/notifications";
import { selectStyle } from "../catalog/data";
import { useSession } from "../app/session";
import { Panel } from "./panel";

type Data = {
  today: string;
  lists: { id: string; name: string; isDefault: boolean }[];
  customers: {
    id: string;
    name: string;
    phone: string;
    priceListId: string | null;
    discountBps: number;
  }[];
  medicines: {
    id: string;
    brand: string;
    generic: string;
    formula: string | null;
    strength: string;
    form: string;
    unit: string;
    units?: { name: string; factor: number }[];
    pricePaisa: number;
    barcode: string | null;
    manufacturer: { name: string };
  }[];
  rates: {
    medicineId: string;
    listId: string;
    effective: string;
    rate: number;
    discountBps: number;
  }[];
  schemes: {
    id: string;
    name: string;
    listId: string;
    starts: string;
    ends: string;
    enabled: boolean;
    priority: number;
    items: { medicineId: string; buy: number; bonus: number }[];
  }[];
  history: {
    id: string;
    createdAt: string;
    actor: { fullName: string } | null;
    action: string;
    before: { ratePaisa?: number } | null;
    after: {
      name?: string;
      customerId?: string;
      listId?: string;
      medicineId?: string;
      rate?: string;
      discountBps?: number;
      schemeId?: string;
      enabled?: boolean;
    };
  }[];
};
type Preview = {
  list: string;
  source?: "PRICE_LIST" | "STOCK";
  scheme: string | null;
  rate: number | null;
  discount: number | null;
  total: number | null;
  bonus: number;
  units: number;
  available: number;
  cost: number | null;
  margin: number | null;
};
const money = (v: number) => formatPKR(BigInt(v));
const labels = {
  list: "New price list",
  rate: "Set rate",
  assign: "Customer terms",
  scheme: "New bonus scheme",
  preview: "Preview pricing",
};
type Action = keyof typeof labels;
const tabs = ["Price lists", "Medicine rates", "Customer discounts", "Bonus schemes", "History"];
export function Pricing() {
  const { activeBranch, tenant } = useSession();
  const wholesale = tenant?.businessType === "WHOLESALE";
  return activeBranch ? (
    <Workspace key={activeBranch.id} url={"/pricing/" + activeBranch.id} wholesale={wholesale} />
  ) : (
    <p>Select a branch.</p>
  );
}
function Workspace({ url, wholesale }: { url: string; wholesale: boolean }) {
  const [data, setData] = useState<Data>();
  const [tab, setTab] = useState(0);
  const [page, setPage] = useState(1);
  const [modal, open] = useState<Action>();
  const [customer, setCustomer] = useState("");
  const [list, setList] = useState("");
  const [rateMedicineId, setRateMedicineId] = useState("");
  const [effective, setEffective] = useState("");
  const [rateDraft, setRateDraft] = useState<string | null>(null);
  const [error, fail] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, reload] = useState(0);
  const [preview, quote] = useState<Preview>();
  const { query, term, search } = useLocalSearch();
  useEffect(() => {
    let live = true;
    request<Data>(url)
      .then((d) => {
        if (live) {
          setData(d);
          fail("");
        }
      })
      .catch((e) => {
        if (live) fail(messageOf(e, "Could not load pricing"));
      });
    return () => {
      live = false;
    };
  }, [url, revision]);
  function show(action?: Action, listId = "", customerId = "") {
    fail("");
    quote(undefined);
    setList(listId);
    setRateMedicineId("");
    setEffective(data?.today ?? "");
    setRateDraft(null);
    setCustomer(customerId);
    open(action);
  }
  async function save(body: Record<string, unknown>) {
    setBusy(true);
    fail("");
    try {
      if (body.action === "preview") {
        quote(await request<Preview>(url, { body }));
        return;
      }
      await request(url, { body });
      show();
      success("Pricing saved");
      reload((n) => n + 1);
    } catch (e) {
      fail(messageOf(e, "Could not save pricing"));
    } finally {
      setBusy(false);
    }
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fields = new FormData(e.currentTarget);
    const body: Record<string, unknown> = { action: modal, ...Object.fromEntries(fields) };
    if (modal === "rate" && !rateMedicineId) {
      fail("Select a medicine before saving.");
      return;
    }
    if (modal === "list") {
      body.isDefault = fields.has("isDefault");
      if (!body.source) delete body.source;
    }
    if (modal === "assign" && !body.listId) body.listId = null;
    if (fields.has("discount")) body.discountBps = Math.round(Number(fields.get("discount")) * 100);
    for (const field of ["buy", "bonus", "priority", "quantity"])
      if (fields.has(field)) body[field] = Number(fields.get(field));
    void save(body);
  }
  if (!data)
    return error ? (
      <Button onClick={() => reload((n) => n + 1)}>{error} · Retry</Button>
    ) : (
      <LoadingSkeleton label="Loading pricing" toolbar columns={5} />
    );
  const lists = new Map(data.lists.map((l) => [l.id, l.name]));
  const factors = new Map(
    data.medicines.map((m) => [m.id, wholesale ? wholesaleBoxFactor(m.unit, m.units) : 1]),
  );
  const meds = new Map(
    data.medicines.map((m) => [
      m.id,
      [
        m.brand,
        m.strength,
        m.form,
        "·",
        wholesale ? "Box" : m.unit,
        "·",
        m.manufacturer.name,
        m.barcode,
      ]
        .filter(Boolean)
        .join(" "),
    ]),
  );
  const clients = new Map(data.customers.map((c) => [c.id, c.name + " " + c.phone]));
  const rateMedicine = data.medicines.find((m) => m.id === rateMedicineId);
  const listRate = data.rates.find(
    (r) =>
      r.medicineId === rateMedicineId && r.listId === list && r.effective.slice(0, 10) <= effective,
  );
  const suggestedRate =
    (listRate?.rate ?? rateMedicine?.pricePaisa ?? 0) * (factors.get(rateMedicineId) ?? 0);
  const selected = data.customers.find((c) => c.id === customer);
  const fallback = data.lists.find((l) => l.isDefault)?.name;
  const headers = [
    ["Price list", "Medicines", "Assigned customers", "Actions"],
    [
      wholesale ? "Medicine / box" : "Medicine / base unit",
      "Price list",
      "Rate",
      "Discount",
      "Effective from",
    ],
    ["Customer", "Price list", "Trade discount", "Actions"],
    ["Scheme", "Medicine", "Buy + free", "Dates", "Priority", "Status", "Actions"],
    ["When", "Changed by", "Action", "Details"],
  ];
  type Row = { key: string; cells: (string | number)[]; action?: React.ReactNode };
  const rows: Row[] =
    tab === 0
      ? data.lists.map((l) => ({
          key: l.id,
          cells: [
            l.name + (l.isDefault ? " · Default" : ""),
            new Set(data.rates.filter((r) => r.listId === l.id).map((r) => r.medicineId)).size,
            data.customers.filter((c) => c.priceListId === l.id).length,
          ],
          action: (
            <div className="flex gap-2">
              <Button size="sm" variant="mist" onClick={() => show("rate", l.id)}>
                Set rate
              </Button>
              {!l.isDefault && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void save({ action: "default", listId: l.id })}
                >
                  Set default
                </Button>
              )}
            </div>
          ),
        }))
      : tab === 1
        ? data.rates.map((r) => ({
            key: r.listId + r.medicineId + r.effective,
            cells: [
              meds.get(r.medicineId) ?? "",
              lists.get(r.listId) ?? "",
              factors.get(r.medicineId)
                ? money(r.rate * factors.get(r.medicineId)!)
                : "Box conversion required",
              r.discountBps / 100 + "%",
              r.effective.slice(0, 10) +
                (r.effective.slice(0, 10) > data.today ? " · Scheduled" : ""),
            ],
          }))
        : tab === 2
          ? data.customers.map((c) => ({
              key: c.id,
              cells: [
                clients.get(c.id) ?? "",
                lists.get(c.priceListId ?? "") ??
                  (fallback ? fallback + " · Default" : "Unassigned"),
                c.discountBps / 100 + "%",
              ],
              action: (
                <Button
                  size="sm"
                  variant="mist"
                  className="size-11 p-0"
                  aria-label={`Edit terms for ${c.name}`}
                  title="Edit terms"
                  onClick={() => show("assign", c.priceListId ?? "", c.id)}
                >
                  <PencilIcon />
                </Button>
              ),
            }))
          : tab === 3
            ? data.schemes.flatMap((s) =>
                s.items.map((i) => ({
                  key: s.id + i.medicineId,
                  cells: [
                    s.name + " · " + lists.get(s.listId),
                    meds.get(i.medicineId) ?? "",
                    factors.get(i.medicineId)
                      ? i.buy / factors.get(i.medicineId)! +
                        " + " +
                        i.bonus / factors.get(i.medicineId)!
                      : "Box conversion required",
                    s.starts.slice(0, 10) + " – " + s.ends.slice(0, 10),
                    s.priority,
                    !s.enabled
                      ? "Paused"
                      : s.starts.slice(0, 10) > data.today
                        ? "Scheduled"
                        : s.ends.slice(0, 10) < data.today
                          ? "Expired"
                          : "Active",
                  ],
                  action: (
                    <Button
                      variant="mist"
                      size="sm"
                      disabled={busy}
                      onClick={() =>
                        void save({ action: "toggle", schemeId: s.id, enabled: !s.enabled })
                      }
                    >
                      {s.enabled ? "Pause" : "Enable"}
                    </Button>
                  ),
                })),
              )
            : data.history.map((h) => {
                const a = h.after;
                return {
                  key: h.id,
                  cells: [
                    new Date(h.createdAt).toLocaleString("en-PK"),
                    h.actor?.fullName ?? "System",
                    h.action.split(".")[1] ?? "",
                    [
                      a.name,
                      lists.get(a.listId ?? ""),
                      clients.get(a.customerId ?? ""),
                      meds.get(a.medicineId ?? ""),
                      a.schemeId ? data.schemes.find((s) => s.id === a.schemeId)?.name : undefined,
                      a.enabled === undefined ? "" : a.enabled ? "Enabled" : "Paused",
                      h.before?.ratePaisa ? money(h.before.ratePaisa) + " →" : "",
                      a.rate ? "Rs " + a.rate : "",
                      a.discountBps !== undefined ? a.discountBps / 100 + "%" : "",
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  ],
                };
              });
  const filtered = rows.filter((r) => r.cells.join(" ").toLowerCase().includes(term));
  const last = Math.max(1, Math.ceil(filtered.length / 10));
  const current = Math.min(page, last);
  const medicine = modal === "rate" || modal === "scheme" || modal === "preview";

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-h1 font-extrabold">Pricing & schemes</h1>
          <p className="text-small text-charcoal-600">
            {wholesale ? "Wholesale rates per box" : "Wholesale rates per base unit"} · Default
            list: {fallback ?? "None"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="mist"
            disabled={!lists.size || !clients.size}
            onClick={() => show("preview")}
          >
            Preview pricing
          </Button>
          <Button onClick={() => show("list")}>New price list</Button>
        </div>
      </header>
      <nav aria-label="Pricing" className="flex flex-wrap gap-1">
        {tabs.map((name, i) => (
          <Button
            key={name}
            size="sm"
            aria-pressed={tab === i}
            variant={tab === i ? "primary" : "ghost"}
            onClick={() => {
              setTab(i);
              search("");
              setPage(1);
            }}
          >
            {name}
          </Button>
        ))}
      </nav>
      {error && !modal && <Alert tone="danger">{error}</Alert>}
      <section
        key={tab}
        className="surface space-y-4 p-4 motion-safe:animate-[panel-in_240ms_ease-out] sm:p-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SearchField
            aria-label={"Search " + tabs[tab]}
            placeholder={"Search " + tabs[tab]?.toLowerCase()}
            className="w-full sm:max-w-sm"
            value={query}
            onChange={(e) => {
              search(e.target.value);
              setPage(1);
            }}
          />
          {tab === 1 && (
            <Button disabled={!lists.size} onClick={() => show("rate")}>
              Set rate
            </Button>
          )}
          {tab === 3 && (
            <Button disabled={!lists.size} onClick={() => show("scheme")}>
              New bonus scheme
            </Button>
          )}
          {tab === 4 && <span className="text-small text-charcoal-600">Last 100 changes</span>}
        </div>
        <div className="overflow-x-auto rounded-xl border border-line-soft">
          <table className="w-full text-left text-small tabular-nums">
            <thead className="bg-cobalt-50 text-cobalt-700">
              <tr>
                {headers[tab]?.map((h) => (
                  <th className="whitespace-nowrap px-4 py-3" scope="col" key={h}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line-soft">
              {filtered.slice((current - 1) * 10, current * 10).map((r) => (
                <tr key={r.key} className="hover:bg-ivory-100">
                  {r.cells.map((v, i) => (
                    <td
                      className="min-w-24 px-4 py-3 first:font-semibold [overflow-wrap:anywhere]"
                      key={i}
                    >
                      {v}
                    </td>
                  ))}
                  {r.action && <td className="whitespace-nowrap px-4 py-3">{r.action}</td>}
                </tr>
              ))}
            </tbody>
          </table>
          {!filtered.length && (
            <p className="p-8 text-center text-small text-charcoal-600">
              {term
                ? "No matches."
                : !lists.size
                  ? "Create a price list to start setting wholesale rates."
                  : "No records yet."}
            </p>
          )}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-3 text-small">
          <span className="mr-auto">{filtered.length} records</span>
          <Button
            size="sm"
            variant="mist"
            disabled={current === 1}
            onClick={() => setPage(current - 1)}
          >
            Previous
          </Button>
          {current} / {last}
          <Button
            size="sm"
            variant="mist"
            disabled={current === last}
            onClick={() => setPage(current + 1)}
          >
            Next
          </Button>
        </footer>
      </section>
      {modal && (
        <Panel title={labels[modal]} busy={busy} close={() => show()}>
          <form onSubmit={submit} onChange={() => quote(undefined)} className="space-y-4">
            <fieldset disabled={busy} className="min-w-0 space-y-4">
              {(modal === "list" || modal === "scheme") && (
                <Field required label="Name" name="name" maxLength={80} />
              )}
              {modal === "list" && (
                <>
                  <label className="block">
                    Copy rates from
                    <select className={selectStyle} name="source">
                      <option value="">Start empty</option>
                      {data.lists.map((l) => (
                        <option key={l.id} value={l.id}>
                          {l.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="isDefault" defaultChecked={!lists.size} />
                    Use as default list
                  </label>
                </>
              )}
              {modal === "preview" && (
                <label className="block">
                  Customer <RequiredMark />
                  <select required className={selectStyle} name="customerId" defaultValue="">
                    <option value="">Select customer</option>
                    {Array.from(clients, ([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {modal === "assign" && (
                <>
                  <p className="font-semibold">{clients.get(customer)}</p>
                  <input type="hidden" name="customerId" value={customer} />
                </>
              )}
              {modal !== "list" && modal !== "preview" && (
                <label className="block">
                  Price list {modal !== "assign" && <RequiredMark />}
                  <select
                    className={selectStyle}
                    required={modal !== "assign"}
                    name="listId"
                    value={list}
                    onChange={(event) => {
                      setList(event.target.value);
                      setRateDraft(null);
                    }}
                  >
                    <option value="">
                      {modal === "assign" ? "Use default" : "Select price list"}
                    </option>
                    {data.lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {modal === "rate" && (
                <RateMedicinePicker
                  wholesale={wholesale}
                  medicines={data.medicines}
                  labels={meds}
                  value={rateMedicineId}
                  onSelect={(id) => {
                    setRateMedicineId(id);
                    setRateDraft(null);
                  }}
                />
              )}
              {medicine && modal !== "rate" && (
                <label className="block">
                  {wholesale ? "Medicine / box" : "Medicine / base unit"} <RequiredMark />
                  <select className={selectStyle} name="medicineId" required defaultValue="">
                    <option value="">Select medicine</option>
                    {Array.from(meds, ([id, name]) => (
                      <option key={id} value={id}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {modal === "rate" && (
                <>
                  <Field
                    required
                    label={wholesale ? "Box rate (Rs)" : "Unit rate (Rs)"}
                    type="number"
                    name="rate"
                    step="0.01"
                    min="0.01"
                    value={rateDraft ?? (suggestedRate > 0 ? (suggestedRate / 100).toFixed(2) : "")}
                    onChange={(event) => setRateDraft(event.target.value)}
                    hint={
                      rateMedicine
                        ? listRate
                          ? "Prefilled from the effective price-list rate."
                          : "Prefilled from the catalog price when available."
                        : undefined
                    }
                  />
                  <Field
                    label="Effective from"
                    name="effective"
                    type="date"
                    value={effective}
                    onChange={(event) => setEffective(event.target.value)}
                    required
                  />
                  <p className="text-small">
                    Saving the same list, medicine and date replaces that rate.
                  </p>
                </>
              )}
              {(modal === "rate" || modal === "assign") && (
                <Field
                  label="Trade discount (%)"
                  name="discount"
                  required
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  defaultValue={(selected?.discountBps ?? 0) / 100}
                  hint="The higher of the customer and medicine discounts applies."
                />
              )}
              {modal === "scheme" && (
                <>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field
                      label={wholesale ? "Buy boxes" : "Buy units"}
                      name="buy"
                      required
                      type="number"
                      min={1}
                      defaultValue={10}
                    />
                    <Field
                      label={wholesale ? "Free boxes" : "Free units"}
                      name="bonus"
                      required
                      type="number"
                      min={1}
                      defaultValue={1}
                    />
                    <Field
                      required
                      label="Starts"
                      type="date"
                      name="starts"
                      defaultValue={data.today}
                    />
                    <Field required label="Ends" type="date" name="ends" />
                  </div>
                  <Field
                    label="Priority"
                    name="priority"
                    required
                    type="number"
                    min={0}
                    max={999}
                    defaultValue={1}
                    hint="Highest priority wins. Ties use the largest free quantity."
                  />
                </>
              )}
              {modal === "preview" && (
                <>
                  <Field
                    required
                    label={wholesale ? "Paid boxes" : "Paid units"}
                    name="quantity"
                    type="number"
                    min={1}
                    defaultValue={10}
                  />
                  <Field
                    required
                    label="Pricing date"
                    type="date"
                    name="date"
                    defaultValue={data.today}
                  />
                </>
              )}
            </fieldset>
            {preview && (
              <div
                className="space-y-2 rounded-xl bg-cobalt-50 p-4 text-small tabular-nums"
                role="status"
              >
                <p className="font-bold">
                  {preview.list} · {preview.scheme ?? "No scheme"}
                </p>
                {Object.entries({
                  [wholesale
                    ? "Box rate"
                    : preview.source === "STOCK"
                      ? "Average unit rate"
                      : "Unit rate"]: preview.rate === null ? "-" : money(preview.rate),
                  Discount: preview.discount === null ? "-" : money(preview.discount),
                  [wholesale ? "Free boxes" : "Free units"]: preview.bonus,
                  [wholesale ? "Total boxes" : "Total units"]: preview.units,
                  "Before tax": preview.total === null ? "-" : money(preview.total),
                  "Estimated cost": preview.cost === null ? "—" : money(preview.cost),
                  "Estimated margin": preview.margin === null ? "—" : money(preview.margin),
                }).map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-3">
                    <span>{k}</span>
                    <strong>{v}</strong>
                  </div>
                ))}
                {preview.cost === null && (
                  <p className="text-danger-500">
                    Insufficient stock. {preview.available} eligible {wholesale ? "boxes" : "units"}{" "}
                    available.
                  </p>
                )}
                {preview.margin !== null && preview.margin < 0 && (
                  <p className="text-danger-500">Below cost after discounts and free units.</p>
                )}
              </div>
            )}
            {error && <Alert tone="danger">{error}</Alert>}
            <Button type="submit" disabled={busy}>
              {busy ? "Please wait…" : modal === "preview" ? "Calculate" : "Save"}
            </Button>
          </form>
        </Panel>
      )}
    </div>
  );
}

function RateMedicinePicker({
  wholesale,
  medicines,
  labels,
  value,
  onSelect,
}: {
  wholesale: boolean;
  medicines: Data["medicines"];
  labels: Map<string, string>;
  value: string;
  onSelect: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const search = useLocalSearch();
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const matches = medicines.filter((m) => {
    const hay = [labels.get(m.id), m.generic, m.formula].filter(Boolean).join(" ").toLowerCase();
    return hay.includes(search.term);
  });

  function close() {
    setExpanded(false);
    search.search("");
  }

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) close();
      }}
      onKeyDown={(event) => {
        if (expanded && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          close();
          trigger.current?.focus();
        }
      }}
    >
      <span id={id + "-label"} className="block text-small font-semibold">
        {wholesale ? "Medicine / box" : "Medicine / base unit"} <RequiredMark />
      </span>
      <input type="hidden" name="medicineId" value={value} />
      <button
        ref={trigger}
        type="button"
        className={selectStyle + " flex items-center justify-between gap-3 px-3 text-left"}
        aria-labelledby={id + "-label " + id + "-value"}
        aria-expanded={expanded}
        aria-controls={expanded ? id + "-choices" : undefined}
        onClick={() => (expanded ? close() : setExpanded(true))}
      >
        <span id={id + "-value"} className="truncate">
          {labels.get(value) ?? "Select medicine"}
        </span>
        <span aria-hidden="true">⌄</span>
      </button>
      {expanded && (
        <div id={id + "-choices"} className="mt-2 space-y-2 rounded-xl border border-line-soft p-2">
          <SearchField
            autoFocus
            placeholder="Search by brand, generic, salt/formula or barcode"
            value={search.query}
            onChange={(event) => search.search(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") event.preventDefault();
            }}
          />
          <div className="max-h-56 overflow-y-auto">
            {matches.slice(0, 50).map((m) => (
              <button
                key={m.id}
                type="button"
                className="block w-full rounded-lg px-3 py-2 text-left text-small hover:bg-cobalt-50 focus-visible:bg-cobalt-50"
                aria-pressed={value === m.id}
                onClick={() => {
                  onSelect(m.id);
                  close();
                  trigger.current?.focus();
                }}
              >
                {labels.get(m.id)}
              </button>
            ))}
            {!matches.length && <p className="px-3 py-2 text-small">No medicines match.</p>}
          </div>
          {matches.length > 50 && (
            <p className="px-3 text-xs text-charcoal-600">
              Showing 50 results. Refine your search.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
