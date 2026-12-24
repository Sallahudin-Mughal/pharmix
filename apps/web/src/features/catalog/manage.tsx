import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { PencilIcon, TrashIcon } from "@/components/ui/icons";
import {
  catalog,
  groups,
  labelStyle,
  selectStyle,
  type References,
  type Rule,
  type Reference,
  type Group,
} from "./data";

type Props = {
  refs: References;
  save: (action: () => Promise<unknown>) => void;
  tax: boolean;
};
export function Manage({ refs, save, group }: Pick<Props, "refs" | "save"> & { group: Group }) {
  const [edit, setEdit] = useState<Reference>();
  const path = "references/" + group;
  return (
    <section className="surface space-y-5 p-5">
      <form
        key={edit?.id ?? group}
        className="flex flex-wrap items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const name = new FormData(form).get("name");
          save(async () => {
            await catalog.save(path, { name }, edit?.id);
            form.reset();
            setEdit(undefined);
          });
        }}
      >
        <Field
          name="name"
          label={groups[group] + " name"}
          defaultValue={edit?.name}
          required
          maxLength={120}
        />
        <Button type="submit">{edit ? "Save changes" : "Add"}</Button>
        {edit && (
          <Button variant="ghost" onClick={() => setEdit(undefined)}>
            Cancel
          </Button>
        )}
      </form>
      <ul className="divide-y divide-line-soft">
        {refs[group].map((row) => (
          <li className="flex flex-wrap items-center gap-2 py-2" key={row.id}>
            <span className="mr-auto break-all">{row.name}</span>
            <Button
              size="sm"
              variant="mist"
              className="size-12 p-0"
              aria-label={`Rename ${row.name}`}
              title="Rename"
              onClick={() => setEdit(row)}
            >
              <PencilIcon />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="size-12 p-0 text-danger-500 hover:bg-danger-50"
              aria-label={`Delete ${row.name}`}
              title="Delete"
              onClick={() => {
                if (confirm("Delete " + row.name + "?"))
                  save(async () => {
                    await catalog.remove(path, row.id);
                    setEdit(undefined);
                  });
              }}
            >
              <TrashIcon />
            </Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Taxes({ refs, save }: Props) {
  const [edit, setEdit] = useState<Rule>();
  if (!refs.taxCategory.length) return <p>Add a tax category in Lists before creating a rule.</p>;
  return (
    <section className="surface space-y-5 p-5">
      <h2 className="text-h3 font-semibold">Tax rules</h2>
      <form
        key={edit?.id ?? "new"}
        className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3"
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const data = Object.fromEntries(new FormData(form));
          save(async () => {
            await catalog.save(
              "rules",
              { ...data, rateBps: Number(data.rateBps), validTo: data.validTo || null },
              edit?.id,
            );
            form.reset();
            setEdit(undefined);
          });
        }}
      >
        <label className={labelStyle}>
          Tax category <RequiredMark />
          <select
            required
            className={selectStyle}
            name="taxCategoryId"
            defaultValue={edit?.taxCategoryId}
          >
            {refs.taxCategory.map((row) => (
              <option key={row.id} value={row.id}>
                {row.name}
              </option>
            ))}
          </select>
        </label>
        <label className={labelStyle}>
          Tax code
          <select className={selectStyle} name="code" defaultValue={edit?.code}>
            {["SALES_TAX", "FURTHER_TAX", "ADV_236G", "ADV_236H"].map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        <label className={labelStyle}>
          Buyer
          <select className={selectStyle} name="buyerType" defaultValue={edit?.buyerType}>
            {["ANY", "FILER", "NON_FILER", "UNREGISTERED"].map((code) => (
              <option key={code}>{code}</option>
            ))}
          </select>
        </label>
        <Field
          name="rateBps"
          label="Rate in basis points (100 = 1%)"
          type="number"
          min={0}
          max={10000}
          defaultValue={edit?.rateBps}
          required
        />
        <Field
          name="validFrom"
          label="From"
          type="date"
          defaultValue={edit?.validFrom.slice(0, 10)}
          required
        />
        <Field
          name="validTo"
          label="Through (optional)"
          type="date"
          defaultValue={edit?.validTo?.slice(0, 10)}
        />
        <div className="flex gap-2">
          <Button type="submit">{edit ? "Save rule" : "Add rule"}</Button>
          {edit && (
            <Button variant="ghost" onClick={() => setEdit(undefined)}>
              Cancel
            </Button>
          )}
        </div>
      </form>
      {refs.rules.map((row) => (
        <div
          key={row.id}
          className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3 text-small"
        >
          <div className="mr-auto">
            <strong>
              {refs.taxCategory.find((c) => c.id === row.taxCategoryId)?.name} · {row.code} ·{" "}
              {row.rateBps} bps
            </strong>
            <p>
              {row.buyerType} · {row.validFrom.slice(0, 10)} to{" "}
              {row.validTo?.slice(0, 10) ?? "open"}
            </p>
          </div>
          <Button
            size="sm"
            variant="mist"
            className="size-12 p-0"
            title="Edit tax rule"
            aria-label="Edit tax rule"
            onClick={() => setEdit(row)}
          >
            <PencilIcon />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            className="size-12 p-0 text-danger-500 hover:bg-danger-50"
            title="Delete tax rule"
            aria-label="Delete tax rule"
            onClick={() => {
              if (confirm("Delete this tax rule?"))
                save(async () => {
                  await catalog.remove("rules", row.id);
                  setEdit(undefined);
                });
            }}
          >
            <TrashIcon />
          </Button>
        </div>
      ))}
    </section>
  );
}
