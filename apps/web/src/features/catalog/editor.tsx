import { importBatches, ImportPanel } from "./import-panel";
import { messageOf } from "@/lib/api";
import { Field, RequiredMark } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog-close";
import { TrashIcon } from "@/components/ui/icons";
import { useLayoutEffect, useRef, useState } from "react";
import { isWholesalePack, wholesalePackKind } from "@pharmix/shared";
import { useSession } from "../app/session";
import {
  catalog,
  groups,
  labelStyle,
  medicineGroups,
  selectStyle,
  type Medicine,
  type References,
} from "./data";

const fields = {
  brand: "Brand",
  generic: "Generic name",
  formula: "Formula / Salt name",
  form: "Form (Tablet/Syrup/etc.)",
  strength: "Dose / Strength",
  unit: "Base unit (smallest,  Pack)",
  buyingPrice: "Buying price per base unit / pack (PKR)",
  price: "Selling price per base unit / pack (PKR)",
};
const placeholders: Partial<Record<keyof typeof fields, string>> = {
  brand: " Panadol",
  generic: " Paracetamol",
  formula: " Paracetamol 500mg / Amoxicillin + Clavulanic Acid",
  form: " Tablet / Syrup / Injection",
  strength: " 500mg / 5ml / 10ml",
  unit: " Pack / Tablet / Bottle",
  buyingPrice: " 120.00",
  price: " 150.00",
};
const flags = {
  controlled: "Controlled drug",
  prescriptionRequired: "Needs doctor prescription",
};
export function Editor({
  item,
  shared,
  refs,
  save,
  cancel,
  busy,
  error,
  openLists,
  refresh,
}: {
  item: Partial<Medicine>;
  shared: boolean;
  refs: References;
  save: (action: () => Promise<unknown>) => void;
  cancel: () => void;
  busy: boolean;
  error: string;
  refresh: () => void;
  openLists: () => void;
}) {
  const { tenant } = useSession();
  const wholesale = tenant?.businessType === "WHOLESALE";
  const [mode, setMode] = useState<"Single" | "Multiple" | "CSV Import">("Single");
  const [rows, setRows] = useState<number[]>([0]);
  const nextId = useRef(1);
  const [issues, setIssues] = useState<Record<number, string>>({});
  const [status, setStatus] = useState("");
  const [working, setWorking] = useState(false);
  const locked = busy || working;
  const multiple = mode === "Multiple";
  const csv = mode === "CSV Import";
  const body = useRef<HTMLDivElement>(null);
  async function submit() {
    if (locked || csv || missing.length) return;
    const forms = Array.from(body.current!.querySelectorAll("form"));
    const active = multiple ? forms : forms.slice(0, 1);
    if (!active.every((form) => form.reportValidity())) return;
    const values = active.map(readMedicine);
    if (!multiple) {
      save(() =>
        catalog.save(
          "medicines",
          { ...values[0], globalId: shared ? item.id : item.globalId },
          shared ? undefined : item.id,
        ),
      );
      return;
    }
    setWorking(true);
    setIssues({});
    setStatus("");
    let checked = 0;
    let created = 0;
    const remaining = new Set(rows);
    const errors: Record<number, string> = {};
    try {
      await importBatches(
        values,
        (value) => value,
        (count, result) => {
          for (const e of result.errors) errors[rows[checked + e.index]] = e.message;
          for (const id of rows.slice(checked, checked + count))
            if (!errors[id]) remaining.delete(id);
          checked += count;
          created += result.created;
        },
      );
      setStatus(created + " saved. " + remaining.size + " to review.");
    } catch (err) {
      setStatus(created + " saved. " + messageOf(err, "Save interrupted"));
    } finally {
      setWorking(false);
      if (created) refresh();
      if (!remaining.size) cancel();
      else {
        setRows([...remaining]);
        setIssues(errors);
        body.current?.scrollTo(0, 0);
      }
    }
  }
  const dialog = useRef<HTMLDialogElement>(null);
  const missing = medicineGroups.filter((key) => !refs[key].length);
  useLayoutEffect(() => {
    const modal = dialog.current!;
    const previousOverflow = document.body.style.overflow;
    modal.showModal();
    document.body.style.overflow = "hidden";
    modal.querySelector<HTMLInputElement>('input[name="brand"]')?.focus();
    return () => {
      modal.close();
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby="medicine-title"
      className="m-auto w-[calc(100%-1.5rem)] max-w-4xl overflow-hidden rounded-xl bg-white p-0 text-charcoal-800 shadow-xl backdrop:bg-charcoal-900/50 backdrop:backdrop-blur-sm"
      onCancel={(event) => {
        event.preventDefault();
        if (!locked) cancel();
      }}
    >
      <div className="flex max-h-[min(90dvh,850px)] flex-col">
        <header className="flex shrink-0 items-center justify-between gap-3 border-b border-line-soft px-5 py-4 sm:px-7">
          <h2 id="medicine-title" className="text-h3 font-bold text-charcoal-900">
            {shared ? "Add from shared catalog" : item.id ? "Edit medicine" : "Add medicine"}
          </h2>
          <DialogClose disabled={locked} onClick={cancel} />
        </header>

        {!item.id && !shared && (
          <div
            role="group"
            aria-label="Add method"
            className="mx-4 mt-3 flex shrink-0 rounded-lg bg-ivory-100 p-1 sm:mx-7"
          >
            {(["Single", "Multiple", "CSV Import"] as const).map((name) => (
              <button
                type="button"
                key={name}
                disabled={locked}
                aria-pressed={mode === name}
                className="flex-1 rounded-md py-2 text-sm font-semibold text-charcoal-600 aria-pressed:bg-white aria-pressed:text-cobalt-700 aria-pressed:shadow-sm"
                onClick={() => {
                  if (name === "Multiple" && nextId.current === 1) {
                    setRows([...rows, nextId.current++]);
                  }
                  setMode(name);
                  body.current?.scrollTo(0, 0);
                }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <div ref={body} className="min-h-0 overflow-y-auto overscroll-contain p-5 sm:px-7">
          {missing.length > 0 && (
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-md bg-ivory-100 p-3 text-small">
              <p>
                Set up {missing.map((key) => groups[key].toLowerCase()).join(", ")} before saving.
              </p>
              <Button disabled={locked} variant="mist" size="sm" onClick={openLists}>
                Open lists
              </Button>
            </div>
          )}

          <div hidden={!csv}>
            <ImportPanel
              complete={refresh}
              busy={working}
              setBusy={setWorking}
              wholesale={wholesale}
            />
          </div>
          <div hidden={csv}>
            {rows.map((id, index) => (
              <form
                key={id}
                hidden={!multiple && index > 0}
                className="space-y-5"
                onSubmit={(event) => {
                  event.preventDefault();
                  void submit();
                }}
              >
                <fieldset disabled={locked} className="min-w-0 space-y-5">
                  {multiple && (
                    <div className="flex items-center justify-between rounded-md bg-ivory-100 px-3 py-1">
                      <h3 className="font-bold">Medicine {index + 1}</h3>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={rows.length === 1}
                        aria-label={`Remove medicine ${index + 1}`}
                        title="Remove medicine"
                        className="bg-danger-500 text-white hover:bg-danger-500 hover:brightness-90 active:brightness-75"
                        onClick={() => {
                          setRows(rows.filter((row) => row !== id));
                          setStatus("");
                        }}
                      >
                        <TrashIcon />
                      </Button>
                    </div>
                  )}
                  {multiple && issues[id] && (
                    <p role="alert" className="text-small text-danger-500">
                      {issues[id]}
                    </p>
                  )}
                  <MedicineFields
                    item={item}
                    refs={refs}
                    creating={shared || !item.id}
                    wholesale={wholesale}
                  />
                </fieldset>
                {multiple && index < rows.length - 1 && <hr className="my-6 border-line-soft" />}
              </form>
            ))}
          </div>
        </div>
        {!csv && (
          <footer className="shrink-0 border-t border-line-soft px-4 py-3 sm:px-7">
            {(multiple ? status : error) && (
              <p role="alert" className="mb-2 max-h-16 overflow-auto text-small text-danger-500">
                {multiple ? status : error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-end gap-2">
              {multiple && (
                <Button
                  size="sm"
                  variant="mist"
                  className="mr-auto"
                  disabled={locked}
                  onClick={() => {
                    setRows([...rows, nextId.current++]);
                    setStatus("");
                    requestAnimationFrame(() =>
                      body.current
                        ?.querySelector<HTMLInputElement>('form:last-child input[name="brand"]')
                        ?.focus(),
                    );
                  }}
                >
                  + Add another
                </Button>
              )}
              <Button
                variant="ghost"
                className={multiple ? "hidden sm:inline-flex" : undefined}
                disabled={locked}
                onClick={cancel}
              >
                Cancel
              </Button>
              <Button disabled={locked || !!missing.length} onClick={submit}>
                {locked ? "Saving…" : multiple ? "Save all (" + rows.length + ")" : "Save medicine"}
              </Button>
            </div>
          </footer>
        )}
      </div>
    </dialog>
  );
}

function readMedicine(form: HTMLFormElement) {
  const data = new FormData(form);
  const factors = data.getAll("factor");
  return {
    ...Object.fromEntries(
      Object.keys(fields)
        .concat(medicineGroups)
        .filter((key) => (key !== "buyingPrice" && key !== "formula") || data.get(key))
        .map((key) => [key, data.get(key) || null]),
    ),
    ...Object.fromEntries(Object.keys(flags).map((key) => [key, data.has(key)])),
    units: data.getAll("pack").map((name, i) => ({ name, factor: Number(factors[i]) })),
  };
}

function MedicineFields({
  item,
  refs,
  creating,
  wholesale,
}: {
  item: Partial<Medicine>;
  refs: References;
  creating: boolean;
  wholesale: boolean;
}) {
  const base = creating && wholesale ? "Box" : item.unit;
  const legacy = wholesale && !!base && wholesalePackKind(base) !== "Box";
  const [units, setUnits] = useState(
    (item.units ?? []).filter((unit) => !wholesale || isWholesalePack(unit.name)),
  );
  const nextPack =
    legacy && !units.some((pack) => wholesalePackKind(pack.name) === "Box") ? "Box" : "Carton";
  return (
    <>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Object.entries(fields).map(([key, label]) => {
          const isPrice = key === "price" || key === "buyingPrice";
          if (wholesale && key === "unit")
            return <input key={key} type="hidden" name="unit" value={base} />;
          if (legacy && isPrice)
            return <input key={key} type="hidden" name={key} value={String(item[key] ?? "")} />;
          return (
            <Field
              key={key}
              name={key}
              label={
                wholesale && isPrice
                  ? `${key === "buyingPrice" ? "Buying" : "Selling"} price per box (PKR)`
                  : label
              }
              placeholder={placeholders[key as keyof typeof fields]}
              maxLength={120}
              required={key !== "buyingPrice" || creating}
              defaultValue={String(item[key as keyof Medicine] ?? "")}
              inputMode={isPrice ? "decimal" : undefined}
              pattern={isPrice ? "[0-9]{1,12}(\\.[0-9]{1,2})?" : undefined}
            />
          );
        })}
        {medicineGroups.map((key) => (
          <label key={key} className={labelStyle}>
            {groups[key]} <RequiredMark />
            <select name={key} required className={selectStyle} defaultValue={item[key] ?? ""}>
              <option value="">Select {groups[key].toLowerCase()}</option>
              {refs[key].map((row) => (
                <option key={row.id}>{row.name}</option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <div className="flex flex-wrap gap-5">
        {Object.entries(flags).map(([key, label]) => (
          <label key={key} className="flex items-center gap-2 text-small">
            <input
              type="checkbox"
              name={key}
              defaultChecked={Boolean(item[key as keyof Medicine])}
            />
            {label}
          </label>
        ))}
      </div>
      <fieldset className="space-y-3 border-t border-line-soft pt-4">
        <legend className="font-semibold">Pack / Carton conversions</legend>
        {wholesale ? (
          <p className="text-small text-charcoal-600">
            {legacy
              ? "This medicine has existing stock records. Use the Box and Carton conversions to receive and sell whole packs."
              : "Box is the smallest stock unit. Add a Carton conversion for the number of boxes it contains."}
          </p>
        ) : (
          <p className="text-small text-charcoal-600">
            Set how many base units are in each larger pack.
          </p>
        )}
        {units.map((unit, index) => (
          <div key={index} className="flex flex-wrap items-end gap-3">
            {wholesale ? (
              <>
                <input name="pack" type="hidden" value={unit.name} />
                <strong className="pb-3">{wholesalePackKind(unit.name)}</strong>
              </>
            ) : (
              <Field
                name="pack"
                label="Bigger unit name ( Carton)"
                placeholder=" Carton / Box"
                required
                value={unit.name}
                onChange={(e) =>
                  setUnits(
                    units.map((row, i) => (i === index ? { ...row, name: e.target.value } : row)),
                  )
                }
              />
            )}
            <Field
              name="factor"
              label={
                wholesale
                  ? legacy
                    ? `Items inside one ${wholesalePackKind(unit.name)?.toLowerCase()}`
                    : "Boxes per carton"
                  : "Base units per pack"
              }
              placeholder=" 24"
              type="number"
              min={wholesale && legacy && wholesalePackKind(unit.name) === "Box" ? 1 : 2}
              max={2147483647}
              required
              value={unit.factor || ""}
              onChange={(e) =>
                setUnits(
                  units.map((row, i) =>
                    i === index ? { ...row, factor: Number(e.target.value) } : row,
                  ),
                )
              }
            />
            <Button
              variant="ghost"
              className="size-11 p-0 text-danger-500 hover:bg-danger-50"
              aria-label={`Remove ${unit.name || "pack"} conversion`}
              title="Remove pack conversion"
              onClick={() => setUnits(units.filter((_, i) => i !== index))}
            >
              <TrashIcon />
            </Button>
          </div>
        ))}
        <Button
          variant="mist"
          size="sm"
          disabled={
            wholesale
              ? units.some((pack) => wholesalePackKind(pack.name) === nextPack)
              : units.length >= 12
          }
          onClick={() => setUnits([...units, { name: wholesale ? nextPack : "", factor: 0 }])}
        >
          {wholesale ? `Add ${nextPack.toLowerCase()} conversion` : "Add pack"}
        </Button>
      </fieldset>
    </>
  );
}
