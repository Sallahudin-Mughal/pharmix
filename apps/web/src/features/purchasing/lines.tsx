import { useState, useEffect } from "react";
import { SearchField } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { Field, RequiredMark } from "@/components/ui/field";
import { catalog, selectStyle, labelStyle, type Page } from "../catalog/data";
import { type Order, type Line } from "./types";
import { fromPaisa } from "@pharmix/shared";

function MedicinePicker({ line }: { line?: Line }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState<Page | null>();
  const [offset, setOffset] = useState(0);
  useEffect(() => {
    if (line) return;
    let live = true;
    const timer = setTimeout(
      () =>
        catalog
          .find("local", query, offset)
          .then((p) => {
            if (live) setPage(p);
          })
          .catch(() => {
            if (live) setPage(null);
          }),
      180,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [line, query, offset]);
  if (line)
    return (
      <>
        <input type="hidden" name="medicineId" value={line.medicineId} />
        <strong>{line.label}</strong>
      </>
    );
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <SearchField
        label="Find medicine"
        placeholder="Brand, generic or barcode"
        value={query}
        onChange={(e) => {
          setPage(undefined);
          setOffset(0);
          setQuery(e.target.value);
        }}
      />
      <label className={labelStyle}>
        Medicine <RequiredMark />
        <select className={selectStyle} name="medicineId" required defaultValue="">
          <option value="">
            {page === null
              ? "Search failed"
              : !page
                ? "Loading…"
                : page.items.length
                  ? "Select medicine"
                  : "No matches in catalog"}
          </option>
          {page?.items.map((m) => (
            <option value={m.id} key={m.id}>
              {m.brand} · {m.strength} · {m.form} · {m.manufacturer}
            </option>
          ))}
        </select>
      </label>
      {page === undefined && (
        <LoadingRegion label="Loading medicines" className="md:col-span-2">
          <Skeleton className="h-1 w-full" />
        </LoadingRegion>
      )}
      {(!!offset || page?.more) && (
        <div className="flex gap-2">
          <Button
            size="sm"
            disabled={!offset}
            onClick={() => {
              setOffset(offset - 50);
              setPage(undefined);
            }}
          >
            Previous
          </Button>
          <Button
            size="sm"
            disabled={!page?.more}
            onClick={() => {
              setOffset(offset + 50);
              setPage(undefined);
            }}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}
export function readLines(data: FormData, receive: boolean) {
  const field = (key: string, i: number) => data.getAll(key)[i];
  return data.getAll("medicineId").map((medicineId, i) => ({
    medicineId,
    packs: Number(field("packs", i)),
    packSize: Number(field("packSize", i)),
    packCostPaisa: field("cost", i),
    ...(receive
      ? {
          batchNo: field("batch", i),
          expiry: field("expiry", i),
          bonus: Number(field("bonus", i)),
          mrpPaisa: field("mrp", i),
          tpPaisa: field("tp", i),
        }
      : {}),
  }));
}
export function Lines({ order, receive }: { order?: Order; receive: boolean }) {
  const [ids, setIds] = useState(order ? order.purchaseOrderItemRows.map((_, i) => i) : [0]);
  return (
    <>
      {ids.map((id, i) => {
        const line = order?.purchaseOrderItemRows[id];
        return (
          <section key={id} className="space-y-4 rounded-xl border border-line-soft p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">Item {i + 1}</h3>
              {!order && ids.length > 1 && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setIds(ids.filter((v) => v !== id))}
                >
                  Remove
                </Button>
              )}
            </div>
            <MedicinePicker line={line} />
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                name="packs"
                label="Paid packs"
                type="number"
                required
                min={1}
                max={100000}
                readOnly={!!line}
                defaultValue={line?.packs ?? 1}
              />
              <Field
                name="packSize"
                label="Units per pack"
                type="number"
                required
                min={1}
                max={10000}
                readOnly={!!line}
                defaultValue={line?.packSize}
              />
              <Field
                name="cost"
                label="Pack cost (Rs)"
                required
                inputMode="decimal"
                readOnly={!!line}
                defaultValue={line ? fromPaisa(BigInt(line.packCostPaisa)) : ""}
              />
              {receive && (
                <>
                  <Field name="batch" label="Batch number" required maxLength={150} />
                  <Field name="expiry" label="Expiry" type="date" required />
                  <Field
                    name="bonus"
                    label="Bonus packs"
                    type="number"
                    min={0}
                    max={100000}
                    defaultValue={0}
                    required
                  />
                  <Field name="mrp" label="MRP per pack (Rs)" required inputMode="decimal" />
                  <Field name="tp" label="Trade price per pack (Rs)" required inputMode="decimal" />
                </>
              )}
            </div>
          </section>
        );
      })}
      {!order && (
        <Button
          variant="mist"
          disabled={ids.length >= 50}
          onClick={() => setIds([...ids, Math.max(...ids) + 1])}
        >
          + Add item
        </Button>
      )}
    </>
  );
}
