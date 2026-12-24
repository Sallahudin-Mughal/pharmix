import { useMemo } from "react";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { formatPKR } from "@pharmix/shared";
import { PurchaseDialog } from "./purchase-dialog";
import { Field } from "@/components/ui/field";
import { ArchiveIcon, LedgerIcon, PencilIcon } from "@/components/ui/icons";
import type { Snapshot, Supplier } from "./types";

export function Suppliers({
  data,
  onEdit,
  onArchive,
  onLedger,
}: {
  data: Snapshot;
  onEdit: (supplier: Supplier) => void;
  onArchive: (supplier: Supplier) => void;
  onLedger: (id: string) => void;
}) {
  const { query, search: setQuery, term: search } = useLocalSearch();
  const rows = useMemo(
    () =>
      data.suppliers.filter((s) =>
        [s.name, s.contact, s.ntn, s.strn].some((value) => value.toLowerCase().includes(search)),
      ),
    [data.suppliers, search],
  );
  const balances = new Map<string, bigint>();
  for (const row of data.ledger) {
    balances.set(
      row.partyId,
      (balances.get(row.partyId) ?? 0n) + BigInt(row.creditPaisa) - BigInt(row.debitPaisa),
    );
  }
  return (
    <div className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-h3 font-bold">
          Suppliers <span className="text-small text-charcoal-600">({rows.length})</span>
        </h2>
        {!!data.suppliers.length && (
          <SearchField
            className="w-full sm:w-80"
            aria-label="Search suppliers"
            placeholder="Name, contact, NTN or STRN"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        )}
      </div>
      <div className="overflow-x-auto rounded-lg border border-line-soft">
        <table aria-label="Suppliers" className="w-full text-left text-small">
          <thead className="whitespace-nowrap bg-ivory-100 text-charcoal-600">
            <tr>
              {["Supplier", "Contact", "NTN", "STRN", "Terms", "Branch balance", "Actions"].map(
                (h) => (
                  <th key={h} scope="col" className="px-3 py-3 font-semibold">
                    {h}
                  </th>
                ),
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-line-soft">
            {rows.map((s) => (
              <tr key={s.id} className="hover:bg-ivory-100">
                <th
                  scope="row"
                  className="min-w-36 px-3 py-4 font-semibold [overflow-wrap:anywhere]"
                >
                  {s.name}
                </th>
                {[s.contact, s.ntn, s.strn].map((v, i) => (
                  <td key={i} className="min-w-24 max-w-52 px-3 py-4 [overflow-wrap:anywhere]">
                    {v || "—"}
                  </td>
                ))}
                <td className="whitespace-nowrap px-3 py-4">
                  {s.termsDays} {s.termsDays === 1 ? "day" : "days"}
                </td>
                <td className="whitespace-nowrap px-3 py-4 tabular-nums">
                  {formatPKR(balances.get(s.id) ?? 0n)}
                </td>
                <td className="px-3 py-4">
                  <div className="flex gap-1">
                    {[
                      { label: "Ledger", Icon: LedgerIcon, run: () => onLedger(s.id) },
                      { label: "Edit", Icon: PencilIcon, run: () => onEdit(s) },
                      { label: "Archive", Icon: ArchiveIcon, run: () => onArchive(s) },
                    ].map(({ label, Icon, run }) => (
                      <button
                        key={label}
                        type="button"
                        aria-label={label + " · " + s.name}
                        className="group relative grid size-11 place-items-center rounded-md text-cobalt-700 hover:bg-mist-100 focus-visible:ring-2 focus-visible:ring-cobalt-500 last:text-danger-500"
                        onClick={run}
                      >
                        <Icon className="size-7 shrink-0" />
                        <span
                          aria-hidden="true"
                          className="pointer-events-none absolute bottom-full right-0 z-10 hidden rounded-md bg-charcoal-900 px-2 py-1 text-xs text-white group-hover:block group-focus-visible:block"
                        >
                          {label}
                        </span>
                      </button>
                    ))}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length && (
        <p className="py-4 text-center text-small text-charcoal-600">
          {search
            ? "No matching suppliers."
            : "No suppliers yet. Select Add supplier to get started."}
        </p>
      )}
    </div>
  );
}

export function SupplierDialog({
  editing,
  busy,
  error,
  onClose,
  onSave,
}: {
  editing: Supplier | null;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (values: object) => void;
}) {
  return (
    <PurchaseDialog
      title={editing ? "Edit supplier" : "Add supplier"}
      submitLabel="Save supplier"
      busy={busy}
      error={error}
      onClose={onClose}
      onSubmit={(f) =>
        onSave({ ...Object.fromEntries(f), id: editing?.id, termsDays: Number(f.get("termsDays")) })
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Supplier name"
          name="name"
          required
          maxLength={150}
          defaultValue={editing?.name}
        />
        <Field label="Contact" name="contact" maxLength={150} defaultValue={editing?.contact} />
        <Field label="NTN" name="ntn" maxLength={150} defaultValue={editing?.ntn} />
        <Field label="STRN" name="strn" maxLength={150} defaultValue={editing?.strn} />
        <Field
          label="Payment terms (kitny din bad payment)"
          type="number"
          name="termsDays"
          min={0}
          max={3650}
          defaultValue={editing?.termsDays ?? 0}
          required
        />
      </div>
    </PurchaseDialog>
  );
}
