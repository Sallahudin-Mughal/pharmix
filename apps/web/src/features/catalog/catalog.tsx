"use client";
import { success } from "@/lib/notifications";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/alert";
import { PencilIcon, ArrowRightIcon } from "@/components/ui/icons";
import { SearchField } from "@/components/ui/search-field";
import { messageOf } from "@/lib/api";
import { useSession } from "../app/session";
import { catalog, type Medicine, type Page, type References } from "./data";
import { Editor } from "./editor";
import { Manage, Taxes } from "./manage";

const tabs = {
  local: "My medicines",
  global: "Shared catalog",
  lists: "Lists",
  tax: "Tax rules",
};
type Tab = keyof typeof tabs;
export function Catalog() {
  const { can } = useSession();
  const manage = can("catalog.manage"),
    tax = can("tax.manage");
  const [tab, setTab] = useState<Tab>("local");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(10);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<Page>();
  const [refs, setRefs] = useState<References>();
  const [edit, setEdit] = useState<Partial<Medicine>>();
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
    if (next !== tab || query || offset) setPage(undefined);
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
      <nav aria-label="Catalog" className="flex flex-wrap gap-1 border-b border-line-soft pb-3">
        {(Object.keys(tabs) as Tab[])
          .filter((key) => key === "local" || key === "global" || (key === "tax" ? tax : manage))
          .map((key) => (
            <Button
              key={key}
              size="sm"
              disabled={busy}
              variant={tab === key ? "secondary" : "ghost"}
              aria-pressed={tab === key}
              onClick={() => open(key)}
            >
              {tabs[key]}
            </Button>
          ))}
      </nav>
      {error && !edit && <Alert tone="danger">{error}</Alert>}

      {!refs ? (
        !error && <p>Loading catalog…</p>
      ) : tab === "lists" ? (
        <Manage refs={refs} save={save} tax={tax} />
      ) : tab === "tax" ? (
        <Taxes refs={refs} save={save} tax={tax} />
      ) : (
        <>
          <SearchField
            label="Search medicines"
            placeholder="Brand, generic name or barcode"
            maxLength={120}
            value={query}
            onChange={(e) => {
              setPage(undefined);
              setQuery(e.target.value);
              setOffset(0);
              setError("");
            }}
          />
          <MedicineTable
            key={JSON.stringify([tab, query, offset, limit])}
            page={page}
            offset={offset}
            limit={limit}
            shared={shared}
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
      {edit && refs && (
        <Editor
          item={edit}
          refresh={() => setRevision((v) => v + 1)}
          shared={shared}
          refs={refs}
          save={save}
          busy={busy}
          error={error}
          tax={tax}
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

function MedicineTable({
  page,
  offset,
  limit,
  shared,
  empty,
  navigate,
  edit,
}: {
  page?: Page;
  offset: number;
  limit: number;
  shared: boolean;
  empty: string;
  navigate: (offset: number, limit: number) => void;
  edit?: (item: Medicine) => void;
}) {
  const total = page?.total ?? 0;
  const current = offset / limit + 1;
  const count = Math.ceil(total / limit);
  const start = Math.max(2, Math.min(current - 2, count - 5));
  const numbers = Array.from({ length: count }, (_, i) => i + 1).filter(
    (n) => n === 1 || n === count || (n >= start && n < start + 5),
  );
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const rows = page?.items ?? [];
  const chosen = rows.filter((r) => selected.has(r.id));
  const all = rows.length > 0 && chosen.length === rows.length;
  const control =
    "inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-ivory-100 text-charcoal-700 enabled:hover:bg-cobalt-50 disabled:opacity-40";
  function download() {
    const cells = [
      "Brand",
      "Generic",
      "Form",
      "Strength",
      "Manufacturer",
      "Barcode",
      ...(shared ? [] : ["Category", "Tax category", "Unit", "Price (Rs)"]),
    ];
    const data = (chosen.length ? chosen : rows).map((r) => [
      r.brand,
      r.generic,
      r.form,
      r.strength,
      r.manufacturer,
      r.barcode,
      ...(shared ? [] : [r.category, r.taxCategory, r.unit, r.price]),
    ]);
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
                Dosage form
                <span className="block text-[11px] font-medium tracking-normal text-charcoal-600">
                  Strength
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
              <th scope="col">Barcode</th>
              {!shared && (
                <th scope="col" className="text-right">
                  Unit price
                </th>
              )}
              {edit && (
                <th scope="col" className="sticky right-0 bg-mist-50 text-center">
                  Action
                </th>
              )}
            </tr>
          </thead>
          <tbody className="[&>tr>td]:border-b [&>tr>td]:border-line-soft [&>tr>td]:px-3 [&>tr>td]:py-3">
            {!rows.length ? (
              <tr>
                <td
                  colSpan={(shared ? 6 : 8) + Number(!!edit)}
                  className="text-center text-charcoal-600"
                >
                  <p className="py-8" role="status">
                    {page ? empty : "Loading medicines…"}
                  </p>
                </td>
              </tr>
            ) : (
              rows.map((r, i) => {
                const action =
                  (shared ? "Add to pharmacy" : "Edit") + " · " + r.brand + " " + r.strength;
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
                        <span className="block text-xs">Prescription required</span>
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
                        <strong className="whitespace-nowrap">Rs {r.price}</strong>
                        <span className="block text-xs text-charcoal-600">per {r.unit}</span>
                      </td>
                    )}
                    {edit && (
                      <td className="sticky right-0 bg-white text-center group-hover:bg-cobalt-50">
                        <button
                          className={control}
                          title={action}
                          aria-label={action}
                          onClick={() => edit(r)}
                        >
                          {shared ? (
                            <span className="text-xl">+</span>
                          ) : (
                            <PencilIcon className="size-4" />
                          )}
                        </button>
                      </td>
                    )}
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
              ? "Showing " + (offset + 1) + "–" + (offset + rows.length) + " of " + total
              : "0 medicines"
            : ""}
        </span>
        {count > 1 && (
          <nav
            aria-label="Medicine pages"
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
                      ? "size-8 rounded-md bg-cobalt-600 font-bold text-white shadow-sm"
                      : control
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
              disabled={!page?.more}
              onClick={() => navigate(offset + limit, limit)}
            >
              <ArrowRightIcon className="size-4" />
            </button>
          </nav>
        )}
      </footer>
    </section>
  );
}
