"use client";
import { confirmMedicineDeletion, success } from "@/lib/notifications";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { LoadingSkeleton, SkeletonRows } from "@/components/ui/skeleton";
import { ArrowRightIcon, EyeIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import { DialogClose } from "@/components/ui/dialog-close";
import { SearchField } from "@/components/ui/search-field";
import { messageOf } from "@/lib/api";
import { useSession } from "../app/session";
import {
  fromPaisa,
  roundHalfUpDivide,
  toPaisa,
  wholesaleBoxFactor,
  wholesalePackKind,
} from "@pharmix/shared";
import { catalog, type Medicine, type Page, type References } from "./data";
import { Editor } from "./editor";
import { Manage, Taxes } from "./manage";

const tabs = {
  local: "My medicines",
  global: "Shared catalog",
  manufacturers: "Manufacturers",
  categories: "Categories",
  lists: "Lists",
  tax: "Tax rules",
};
type Tab = keyof typeof tabs;

function PillNavigation({
  label,
  className,
  children,
}: {
  label: string;
  className: string;
  children: ReactNode;
}) {
  const nav = useRef<HTMLElement>(null);
  const [pill, setPill] = useState<{ x: number; y: number; width: number; height: number }>();

  useLayoutEffect(() => {
    const container = nav.current;
    const active = container?.querySelector<HTMLElement>(
      "[aria-pressed='true'], [aria-current='page']",
    );
    if (!container || !active) return;
    const measure = () => {
      const next = {
        x: active.offsetLeft,
        y: active.offsetTop,
        width: active.offsetWidth,
        height: active.offsetHeight,
      };
      setPill((previous) =>
        previous?.x === next.x &&
        previous.y === next.y &&
        previous.width === next.width &&
        previous.height === next.height
          ? previous
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(container);
    container.querySelectorAll("button").forEach((button) => observer.observe(button));
    return () => observer.disconnect();
  }, [children]);

  return (
    <nav ref={nav} aria-label={label} className={`relative isolate ${className}`}>
      {pill && (
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-0 rounded-pill bg-cobalt-600 shadow-cobalt motion-safe:transition-[transform,width,height] motion-safe:duration-300 motion-safe:ease-soft"
          style={{
            width: pill.width,
            height: pill.height,
            transform: `translate(${pill.x}px, ${pill.y}px)`,
          }}
        />
      )}
      {children}
    </nav>
  );
}
export function Catalog() {
  const { can } = useSession();
  const manage = can("catalog.manage"),
    tax = can("tax.manage");
  const [tab, setTab] = useState<Tab>("local");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(10);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page>();
  const [paginationTotal, setPaginationTotal] = useState(0);
  const [refs, setRefs] = useState<References>();
  const [edit, setEdit] = useState<Partial<Medicine>>();
  const [view, setView] = useState<Medicine>();
  const [error, setError] = useState("");

  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    let active = true;
    catalog
      .references()
      .then((data) => {
        if (active) setRefs(data);
      })
      .catch((err) => {
        if (active) setError(messageOf(err, "Unable to load lists"));
      });
    return () => {
      active = false;
    };
  }, [revision]);
  useEffect(() => {
    if (tab !== "local" && tab !== "global") return;
    let active = true;

    const timer = setTimeout(
      () =>
        catalog
          .find(tab, query, offset, limit)
          .then((data) => {
            if (!active) return;
            setPaginationTotal(data.total);
            if (offset && offset >= data.total) {
              setOffset(Math.max(0, Math.ceil(data.total / limit) - 1) * limit);
              return;
            }
            setPage(data);
          })
          .catch((err) => {
            if (active) setError(messageOf(err, "Search failed"));
          }),
      query ? 120 : 0,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [tab, query, offset, limit, revision]);

  function open(next: Tab) {
    if (next !== tab || query || offset) {
      setPage(undefined);
      if (next !== tab || query) setPaginationTotal(0);
    }
    setTab(next);
    setEdit(undefined);
    setError("");

    setQuery("");
    setOffset(0);
  }
  async function save(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");

    try {
      await action();
      if (edit) setEdit(undefined);
      setRevision((value) => value + 1);
      success(edit ? "Medicine saved" : "Catalog updated");
    } catch (err) {
      setError(messageOf(err, "Could not save changes"));
    } finally {
      setBusy(false);
    }
  }
  async function removeMedicine(item: Medicine) {
    if (!(await confirmMedicineDeletion(`${item.brand} ${item.strength}`))) return;
    setBusy(true);
    setError("");
    try {
      await catalog.remove("medicines", item.id);
      setPage(undefined);
      setRevision((value) => value + 1);
      success("Medicine deleted");
    } catch (err) {
      setError(messageOf(err, "Could not delete medicine"));
    } finally {
      setBusy(false);
    }
  }

  const shared = tab === "global";
  return (
    <fieldset disabled={busy} className="flex min-w-0 flex-col gap-5">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-extrabold text-charcoal-900">Medicine catalog</h1>
        {manage && tab === "local" && (
          <Button
            disabled={!refs}
            onClick={() => {
              setError("");
              setEdit({});
            }}
          >
            + Add medicine
          </Button>
        )}
      </header>
      <PillNavigation
        label="Catalog"
        className="catalog-tabs flex flex-wrap gap-1 border-b border-line-soft pb-3"
      >
        {(Object.keys(tabs) as Tab[])
          .filter((key) => {
            if (key === "local" || key === "global") return true;
            if (key === "tax") return tax;
            if (key === "lists") return manage && tax;
            return manage;
          })
          .map((key) => (
            <Button
              key={key}
              size="sm"
              disabled={busy}
              variant="ghost"
              className="relative z-10 rounded-pill focus-visible:ring-2 focus-visible:ring-cobalt-500"
              aria-pressed={tab === key}
              onClick={() => open(key)}
            >
              {tabs[key]}
            </Button>
          ))}
      </PillNavigation>
      {error && !edit && <Alert tone="danger">{error}</Alert>}

      {!refs ? (
        !error && <LoadingSkeleton label="Loading catalog" columns={6} />
      ) : tab === "lists" || tab === "manufacturers" || tab === "categories" ? (
        <Manage
          key={tab}
          refs={refs}
          save={save}
          group={
            tab === "manufacturers"
              ? "manufacturer"
              : tab === "categories"
                ? "category"
                : "taxCategory"
          }
        />
      ) : tab === "tax" ? (
        <Taxes refs={refs} save={save} tax={tax} />
      ) : (
        <>
          <SearchField
            label="Search medicines"
            placeholder="Brand, generic name or salt/formula"
            maxLength={120}
            value={query}
            onChange={(e) => {
              setPage(undefined);
              setPaginationTotal(0);
              setQuery(e.target.value);
              setOffset(0);
              setError("");
            }}
          />
          <MedicineTable
            key={JSON.stringify([tab, query, limit])}
            page={page}
            total={paginationTotal}
            loading={!page && !error}
            offset={offset}
            limit={limit}
            shared={shared}
            view={setView}
            remove={manage && !shared ? removeMedicine : undefined}
            empty={
              error
                ? "Search unavailable"
                : query
                  ? "No matching medicines."
                  : shared
                    ? "No shared medicines available to add."
                    : "No medicines yet. Add a medicine or import a file."
            }
            navigate={(next, size) => {
              setPage(undefined);
              setOffset(next);
              setLimit(size);
              setError("");
            }}
            edit={
              manage
                ? (item) => {
                    setError("");
                    setEdit(item);
                  }
                : undefined
            }
          />
        </>
      )}
      {view && <MedicineDetails item={view} shared={shared} close={() => setView(undefined)} />}
      {edit && refs && (
        <Editor
          item={edit}
          refresh={() => setRevision((v) => v + 1)}
          shared={shared}
          refs={refs}
          save={save}
          busy={busy}
          error={error}
          openLists={() => open("lists")}
          cancel={() => {
            setEdit(undefined);
            setError("");
          }}
        />
      )}
    </fieldset>
  );
}

function catalogPackPrice(
  value: string | null | undefined,
  medicine: Medicine,
  wholesale: boolean,
) {
  if (value == null) return undefined;
  const factor = wholesale ? wholesaleBoxFactor(medicine.unit, medicine.units) : 1;
  return factor ? `Rs ${fromPaisa(toPaisa(value) * BigInt(factor))}` : undefined;
}

function buyingPrice(medicine: Medicine, wholesale: boolean) {
  const factor = wholesale ? wholesaleBoxFactor(medicine.unit, medicine.units) : 1;
  const unit = wholesale ? "box" : medicine.unit;
  const saved = catalogPackPrice(medicine.buyingPrice, medicine, wholesale);
  if (saved) return { amount: saved, unit, fromReceipt: false };
  const received = medicine.receivedCost;
  if (!received || received.packSize <= 0) return undefined;
  const cost = toPaisa(received.packCost);
  return {
    amount: `Rs ${fromPaisa(factor ? roundHalfUpDivide(cost * BigInt(factor), BigInt(received.packSize)) : cost)}`,
    unit: factor ? unit : "purchase pack",
    fromReceipt: true,
  };
}

function BuyingPriceCell({ medicine, wholesale }: { medicine: Medicine; wholesale: boolean }) {
  const price = buyingPrice(medicine, wholesale);
  return (
    <td className="text-right tabular-nums">
      {price ? (
        <>
          <strong className="whitespace-nowrap">{price.amount}</strong>
          <small className="block text-xs text-charcoal-600">
            per {price.unit}
            {price.fromReceipt ? " · latest receipt" : ""}
          </small>
        </>
      ) : (
        <small className="text-xs text-charcoal-600">
          {medicine.buyingPrice == null ? "Not set" : "Box conversion required"}
        </small>
      )}
    </td>
  );
}

function MedicineDetails({
  item,
  shared,
  close,
}: {
  item: Medicine;
  shared: boolean;
  close: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const wholesale = useSession().tenant?.businessType === "WHOLESALE";
  const boxFactor = wholesaleBoxFactor(item.unit, item.units);
  const conversions = wholesale
    ? item.units?.filter((pack) => wholesalePackKind(pack.name) === "Carton")
    : item.units;
  useLayoutEffect(() => {
    const modal = dialog.current!;
    modal.showModal();
    return () => modal.close();
  }, []);

  const details: [string, string | null | undefined][] = [
    ["Generic name", item.generic],
    ["Formula / Salt", item.formula],
    ["Manufacturer", item.manufacturer],
    ["Form", item.form],
    ["Dose / Strength", item.strength],
  ];
  if (!shared) {
    details.push(
      ["Category", item.category],
      [
        wholesale ? "Smallest wholesale unit" : "Base unit (smallest)",
        wholesale ? (boxFactor ? "Box" : "Box conversion required") : item.unit,
      ],
      [
        wholesale ? "Selling price per box" : "Selling price",
        catalogPackPrice(item.price, item, wholesale),
      ],
    );
    if (item.buyingPrice !== undefined) {
      const price = buyingPrice(item, wholesale);
      details.push(["Buying price", price ? `${price.amount} per ${price.unit}` : undefined]);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="medicine-details-title"
      className="m-auto max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-xl bg-white p-0 text-charcoal-800 shadow-xl backdrop:bg-charcoal-900/50"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <header className="flex items-center justify-between gap-4 border-b border-line-soft px-5 py-4">
        <h2 id="medicine-details-title" className="break-words text-h3 font-bold">
          {item.brand}
        </h2>
        <DialogClose onClick={close} />
      </header>
      <div className="space-y-4 p-5">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs font-semibold text-charcoal-600">{label}</dt>
              <dd className="mt-1 break-words">{value ?? "—"}</dd>
            </div>
          ))}
        </dl>
        {!shared && (item.controlled || item.prescriptionRequired) && (
          <ul className="list-inside list-disc border-t border-line-soft pt-3 text-sm">
            {item.controlled && <li>Controlled drug</li>}
            {item.prescriptionRequired && <li>Prescription required</li>}
          </ul>
        )}
        {!!conversions?.length && (
          <section className="border-t border-line-soft pt-3">
            <h3 className="font-semibold">Pack conversions</h3>
            <ul className="mt-1 text-sm">
              {conversions.map(({ name, factor }) => (
                <li key={name}>
                  {wholesale
                    ? boxFactor && factor % boxFactor === 0
                      ? `Carton = ${factor / boxFactor} boxes`
                      : "Carton conversion needs review"
                    : `${name} = ${factor} × ${item.unit}`}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </dialog>
  );
}

function MedicineTable({
  page,
  total,
  loading,
  offset,
  limit,
  shared,
  empty,
  navigate: onNavigate,
  view,
  edit,
  remove,
}: {
  page?: Page;
  total: number;
  loading: boolean;
  offset: number;
  limit: number;
  shared: boolean;
  empty: string;
  navigate: (offset: number, limit: number) => void;
  view: (item: Medicine) => void;
  edit?: (item: Medicine) => void;
  remove?: (item: Medicine) => void;
}) {
  const { tenant, can } = useSession();
  const wholesale = tenant?.businessType === "WHOLESALE";
  const current = offset / limit + 1;
  const count = Math.ceil(total / limit);
  const start = Math.max(2, Math.min(current - 2, count - 5));
  const numbers = Array.from({ length: count }, (_, i) => i + 1).filter(
    (n) => n === 1 || n === count || (n >= start && n < start + 5),
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  function navigate(nextOffset: number, nextLimit: number) {
    setSelected(new Set());
    onNavigate(nextOffset, nextLimit);
  }
  const rows = page?.items ?? [];
  const showBuyingPrice = !shared && can("catalog.manage");
  const chosen = rows.filter((r) => selected.has(r.id));
  const all = rows.length > 0 && chosen.length === rows.length;
  const control =
    "inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-ivory-100 text-charcoal-700 enabled:hover:bg-cobalt-50 disabled:opacity-40";
  function download() {
    const cells = [
      "Brand",
      "Generic",
      "Form",
      "Dose / Strength",
      "Manufacturer",
      ...(shared ? [] : ["Category", "Unit", "Selling price (Rs)"]),
      ...(showBuyingPrice ? ["Buying price (Rs)", "Buying price unit"] : []),
    ];
    const data = (chosen.length ? chosen : rows).map((r) => {
      const cost = showBuyingPrice ? buyingPrice(r, wholesale) : undefined;
      return [
        r.brand,
        r.generic,
        r.form,
        r.strength,
        r.manufacturer,
        ...(shared
          ? []
          : [
              r.category,
              wholesale ? "Box" : r.unit,
              catalogPackPrice(r.price, r, wholesale)?.slice(3),
            ]),
        ...(showBuyingPrice ? [cost?.amount.slice(3), cost?.unit] : []),
      ];
    });
    const csv = [cells, ...data]
      .map((row) =>
        row
          .map((v) => {
            const value = v ?? "";
            return (
              '"' + (/^[\s]*[=+@-]/.test(value) ? "'" : "") + value.replaceAll('"', '""') + '"'
            );
          })
          .join(","),
      )
      .join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = "medicines-page-" + current + ".csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }
  return (
    <section className="surface min-w-0 overflow-hidden">
      <div
        key={offset + "-" + limit}
        className="max-h-[62dvh] overflow-auto"
        role="region"
        tabIndex={0}
        aria-label="Medicine results"
      >
        <table
          aria-label={shared ? "Shared catalog" : "My medicines"}
          className="w-full min-w-[800px] border-separate border-spacing-0 text-left text-[13px]"
        >
          <thead className="sticky top-0 z-20 bg-mist-50 text-xs tracking-wide text-charcoal-700">
            <tr className="[&>th]:whitespace-nowrap [&>th]:border-b [&>th]:border-[#dce1fc] [&>th]:px-3 [&>th]:py-4 [&>th]:font-bold">
              <th scope="col">
                <input
                  type="checkbox"
                  className="accent-[#5065f6]"
                  aria-label="Select page"
                  checked={all}
                  disabled={!rows.length}
                  onChange={() => setSelected(new Set(all ? [] : rows.map((r) => r.id)))}
                />
              </th>
              <th scope="col">No.</th>
              <th scope="col" className="min-w-[160px]">
                Medicine
                <span className="block text-[11px] font-medium tracking-normal text-charcoal-600">
                  Brand &amp; generic
                </span>
              </th>
              <th scope="col">
                Form
                <span className="block text-[11px] font-medium tracking-normal text-charcoal-600">
                  Dose / Strength
                </span>
              </th>
              <th scope="col">Manufacturer</th>
              {!shared && (
                <th scope="col">
                  Category
                  <span className="block text-[11px] font-medium tracking-normal text-charcoal-600">
                    Tax category
                  </span>
                </th>
              )}
              <th scope="col">Batch no.</th>
              {!shared && (
                <th scope="col" className="text-right">
                  Selling price
                </th>
              )}
              {showBuyingPrice && (
                <th scope="col" className="text-right">
                  Buying price
                </th>
              )}
              <th scope="col" className="sticky right-0 bg-mist-50 text-center">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="[&>tr>td]:border-b [&>tr>td]:border-line-soft [&>tr>td]:px-3 [&>tr>td]:py-3">
            {loading ? (
              <SkeletonRows
                columns={(shared ? 7 : 9) + Number(showBuyingPrice)}
                label="Loading medicines"
              />
            ) : !rows.length ? (
              <tr>
                <td
                  colSpan={(shared ? 7 : 9) + Number(showBuyingPrice)}
                  className="text-center text-charcoal-600"
                >
                  <p className="py-8" role="status">
                    {empty}
                  </p>
                </td>
              </tr>
            ) : (
              rows.map((r, i) => {
                const action =
                  (shared ? "Add to pharmacy" : "Edit") + " Â· " + r.brand + " " + r.strength;
                return (
                  <tr key={r.id} className="group hover:bg-cobalt-50 [overflow-wrap:anywhere]">
                    <td>
                      <input
                        type="checkbox"
                        className="accent-[#5065f6]"
                        aria-label={"Select " + r.brand + " " + r.strength}
                        checked={selected.has(r.id)}
                        onChange={() => {
                          const next = new Set(selected);
                          if (!next.delete(r.id)) next.add(r.id);
                          setSelected(next);
                        }}
                      />
                    </td>
                    <td className="whitespace-nowrap tabular-nums text-charcoal-500">
                      {offset + i + 1}
                    </td>
                    <th scope="row" className="border-b border-line-soft px-3 py-3 font-semibold">
                      {r.brand}
                      <span className="block text-xs font-normal text-charcoal-600">
                        {r.generic}
                      </span>
                      {r.controlled && (
                        <span className="block text-xs text-danger-500">Controlled</span>
                      )}
                      {r.prescriptionRequired && (
                        <span className="block text-xs">Needs doctor prescription</span>
                      )}
                    </th>
                    <td>
                      {r.form}
                      <span className="block text-xs text-charcoal-600">{r.strength}</span>
                    </td>
                    <td>{r.manufacturer}</td>
                    {!shared && (
                      <td>
                        {r.category}
                        <span className="block text-xs text-charcoal-600">{r.taxCategory}</span>
                      </td>
                    )}
                    <td className="min-w-[100px] font-mono text-xs">{r.barcode || "—"}</td>
                    {!shared && (
                      <td className="text-right tabular-nums">
                        <strong className="whitespace-nowrap">
                          {catalogPackPrice(r.price, r, wholesale) ?? "—"}
                        </strong>
                        <span className="block text-xs text-charcoal-600">
                          per {wholesale ? "box" : r.unit}
                        </span>
                      </td>
                    )}
                    {showBuyingPrice && <BuyingPriceCell medicine={r} wholesale={wholesale} />}
                    <td className="sticky right-0 bg-white text-center group-hover:bg-cobalt-50">
                      <div className="flex justify-center gap-1.5">
                        <button
                          type="button"
                          className={control}
                          title="View medicine"
                          aria-label={`View ${r.brand} ${r.strength}`}
                          onClick={() => view(r)}
                        >
                          <EyeIcon className="size-4" />
                        </button>
                        {edit && (
                          <button
                            type="button"
                            className={control}
                            title={action}
                            aria-label={action}
                            onClick={() => edit(r)}
                          >
                            {shared ? (
                              <PlusIcon className="size-4" />
                            ) : (
                              <PencilIcon className="size-4" />
                            )}
                          </button>
                        )}
                        {remove && (
                          <button
                            type="button"
                            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-danger-50 text-danger-500 enabled:hover:brightness-95 disabled:opacity-40"
                            title="Delete medicine"
                            aria-label={`Delete ${r.brand} ${r.strength}`}
                            onClick={() => void remove(r)}
                          >
                            <TrashIcon className="size-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <footer className="flex flex-wrap items-center gap-x-4 gap-y-3 bg-white px-4 py-3 text-xs">
        <label className="flex items-center gap-2 whitespace-nowrap font-medium text-charcoal-700">
          Show up to
          <select
            className="h-9 rounded-lg border border-line-soft bg-white px-2 font-semibold text-charcoal-900 shadow-xs focus:ring-2 focus:ring-cobalt-500"
            value={limit}
            onChange={(e) => navigate(0, Number(e.target.value))}
          >
            {[10, 25, 50, 100].map((size) => (
              <option key={size}>{size}</option>
            ))}
          </select>
          entries
        </label>
        <button
          disabled={!rows.length}
          className="flex h-9 items-center gap-2 whitespace-nowrap rounded-lg bg-cobalt-50 px-3 font-semibold text-cobalt-700 hover:bg-cobalt-100 disabled:opacity-50"
          onClick={download}
        >
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4" />
          </svg>
          {chosen.length ? "Export selected (" + chosen.length + ")" : "Export page"}
        </button>
        <span role="status" className="whitespace-nowrap tabular-nums text-charcoal-600">
          {page
            ? total
              ? `Showing ${offset + 1}–${offset + rows.length} of ${total}`
              : "0 medicines"
            : ""}
        </span>
        {count > 1 && (
          <PillNavigation
            label="Medicine pages"
            className="ml-auto flex flex-wrap items-center justify-end gap-1"
          >
            <button
              className={control}
              aria-label="Previous page"
              disabled={current === 1}
              onClick={() => navigate(offset - limit, limit)}
            >
              <ArrowRightIcon className="size-4 rotate-180" />
            </button>
            {numbers.map((n, i) => (
              <span className="flex items-center gap-1" key={n}>
                {i > 0 && n > numbers[i - 1] + 1 && <span>…</span>}
                <button
                  aria-label={"Page " + n}
                  aria-current={n === current ? "page" : undefined}
                  className={
                    n === current
                      ? "relative z-10 size-8 rounded-pill font-bold text-white focus-visible:ring-2 focus-visible:ring-cobalt-500"
                      : "relative z-10 inline-flex size-8 shrink-0 items-center justify-center rounded-pill text-charcoal-700 hover:bg-cobalt-50/50 focus-visible:ring-2 focus-visible:ring-cobalt-500"
                  }
                  onClick={() => {
                    if (n !== current) navigate((n - 1) * limit, limit);
                  }}
                >
                  {n}
                </button>
              </span>
            ))}
            <button
              className={control}
              aria-label="Next page"
              disabled={current >= count}
              onClick={() => navigate(offset + limit, limit)}
            >
              <ArrowRightIcon className="size-4" />
            </button>
          </PillNavigation>
        )}
      </footer>
    </section>
  );
}
