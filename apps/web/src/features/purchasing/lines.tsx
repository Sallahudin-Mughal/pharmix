import { useState, useEffect } from "react";
import { SearchField } from "@/components/ui/search-field";
import { Button } from "@/components/ui/button";
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { Field, RequiredMark } from "@/components/ui/field";
import { TrashIcon } from "@/components/ui/icons";
import { catalog, selectStyle, labelStyle, type Page } from "../catalog/data";
import { day, type Order, type Line, type Batch } from "./types";
import { fromPaisa, wholesaleBoxFactor } from "@pharmix/shared";

function MedicinePicker({ line }: { line?: Pick<Line, "label" | "medicineId"> }) {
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
        placeholder="Brand, generic, salt/formula or barcode"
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
    ...(field("stockUnit", i) ? { stockUnit: field("stockUnit", i) } : {}),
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
function PurchasePackFields({
  line,
  batch,
  wholesale,
}: {
  line?: Line;
  batch?: Batch;
  wholesale: boolean;
}) {
  const batchFactor = wholesaleBoxFactor(batch?.medicine.unit, batch?.medicine.units);
  const batchBoxes = batch && batchFactor ? batch.packSize / batchFactor : undefined;
  const [unit, setUnit] = useState(
    batchBoxes && Number.isInteger(batchBoxes) && batchBoxes > 1 ? "Carton" : "Box",
  );
  const boxFactor = wholesaleBoxFactor(line?.medicine?.unit, line?.medicine?.units);
  const boxes = line && boxFactor ? line.packSize / boxFactor : undefined;
  const wholePack = wholesale ? (line ? (boxes === 1 ? "Box" : "Carton") : unit) : "Carton";
  return (
    <>
      {wholesale && !line ? (
        <label className={labelStyle}>
          Purchase unit <RequiredMark />
          <select
            name="stockUnit"
            className={selectStyle}
            value={unit}
            onChange={(event) => setUnit(event.target.value)}
          >
            <option>Box</option>
            <option>Carton</option>
          </select>
        </label>
      ) : (
        <input type="hidden" name="stockUnit" value="" />
      )}
      <Field
        name="packs"
        label={`Paid ${wholePack === "Box" ? "boxes" : "cartons"}`}
        type="number"
        required
        min={1}
        max={100000}
        readOnly={!!line}
        defaultValue={line?.packs ?? batch?.item.packs ?? 1}
      />
      {wholesale && line ? (
        <>
          <input type="hidden" name="packSize" value={line.packSize} />
          {wholePack === "Carton" && (
            <Field
              label="Boxes per carton"
              value={boxes && Number.isInteger(boxes) ? boxes : "Conversion required"}
              readOnly
            />
          )}
        </>
      ) : wholesale && wholePack === "Box" ? (
        <input name="packSize" type="hidden" value={1} />
      ) : (
        <Field
          name="packSize"
          label={wholesale ? "Boxes per carton" : "Packs per carton"}
          type="number"
          required
          min={wholesale ? 2 : 1}
          max={10000}
          readOnly={!!line}
          defaultValue={line?.packSize ?? (wholesale ? batchBoxes : batch?.packSize)}
        />
      )}
      <Field
        name="cost"
        label={`Cost per ${wholePack.toLowerCase()} (Rs)`}
        required
        inputMode="decimal"
        placeholder="e.g. 1,920.00"
        readOnly={!!line}
        defaultValue={line || batch ? fromPaisa(BigInt((line ?? batch)!.packCostPaisa)) : ""}
      />
    </>
  );
}

export function Lines({
  order,
  batch,
  receive,
  wholesale,
}: {
  order?: Order;
  batch?: Batch;
  receive: boolean;
  wholesale: boolean;
}) {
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
                  aria-label={`Remove item ${i + 1}`}
                  title="Remove item"
                  className="bg-danger-500 text-white hover:bg-danger-500 hover:brightness-90 active:brightness-75"
                  onClick={() => setIds(ids.filter((v) => v !== id))}
                >
                  <TrashIcon className="size-4" />
                </Button>
              )}
            </div>
            <MedicinePicker
              line={
                line ??
                (batch && {
                  medicineId: batch.medicineId,
                  label: `${batch.medicine.brand} ${batch.medicine.strength}`,
                })
              }
            />
            <div className="grid gap-3 sm:grid-cols-3">
              <PurchasePackFields line={line} batch={batch} wholesale={wholesale} />
              {receive && (
                <>
                  <Field
                    name="batch"
                    label="Batch number"
                    required
                    maxLength={150}
                    defaultValue={batch?.batchNo}
                  />
                  <Field
                    name="expiry"
                    label="Expiry"
                    type="date"
                    required
                    defaultValue={batch && day(batch.expiry)}
                  />
                  <Field
                    name="bonus"
                    label={
                      wholesale
                        ? "Bonus boxes / cartons (same purchase unit)"
                        : "Bonus cartons (optional)"
                    }
                    type="number"
                    min={0}
                    max={100000}
                    defaultValue={batch?.item.bonus ?? 0}
                  />
                  <Field
                    name="mrp"
                    label={wholesale ? "MRP per purchase unit (Rs)" : "MRP per carton (Rs)"}
                    required
                    inputMode="decimal"
                    placeholder="e.g. 2,750.00"
                    defaultValue={batch && fromPaisa(BigInt(batch.mrpPaisa))}
                  />
                  <Field
                    name="tp"
                    label={
                      wholesale
                        ? "Trade price per purchase unit (Rs)"
                        : "Trade price per carton (Rs)"
                    }
                    required
                    inputMode="decimal"
                    placeholder="e.g. 2,330.00"
                    defaultValue={batch && fromPaisa(BigInt(batch.tpPaisa))}
                  />
                </>
              )}
            </div>
          </section>
        );
      })}
      {!order && !batch && (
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
