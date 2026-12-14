"use client";

import { useCallback, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import {
  messageOf,
  documentApi,
  type AllocatedNumber,
  type DocumentSequence,
  type DocumentType,
} from "@/lib/api";
import { useSession } from "@/features/app/session";

const DOC_TYPES: Array<{ value: DocumentType; label: string }> = [
  { value: "SALE", label: "Sale / retail invoice" },
  { value: "WSALE", label: "Wholesale invoice" },
  { value: "PO", label: "Purchase order" },
  { value: "GRN", label: "Goods received note" },
  { value: "CREDIT_NOTE", label: "Credit note" },
  { value: "CHALLAN", label: "Delivery challan" },
  { value: "RECEIPT", label: "Payment receipt" },
  { value: "TRANSFER", label: "Stock transfer" },
];

const DOC_LABEL = Object.fromEntries(DOC_TYPES.map((type) => [type.value, type.label])) as Record<
  DocumentType,
  string
>;

export function Documents() {
  const { can, branches, activeBranch, features } = useSession();
  const [sequences, setSequences] = useState<DocumentSequence[] | null>(null);
  const [allocated, setAllocated] = useState<AllocatedNumber | null>(null);
  const [error, setError] = useState<string | null>(null);
  const types = DOC_TYPES.filter(({ value }) => {
    if (value === "SALE") return features["retail.pos"];
    if (value === "WSALE") return features["wholesale.invoicing"];
    return true;
  });
  const [selectedType, setDocType] = useState<DocumentType>("SALE");
  const docType = types.some(({ value }) => value === selectedType)
    ? selectedType
    : (types[0]?.value ?? "PO");
  const [branchId, setBranchId] = useState(activeBranch?.id ?? "");
  const [padding, setPadding] = useState("6");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const result = await documentApi.list();
      setSequences(result.sequences);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught, "Could not load document sequences."));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!branchId && activeBranch) setBranchId(activeBranch.id);
  }, [activeBranch, branchId]);

  const manage = can("document.sequence.manage");

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Documents</p>
          <h1 className="mt-2 text-h1 font-extrabold text-charcoal-900">Numbering</h1>
          <p className="mt-2 max-w-xl text-body text-charcoal-600">
            Every sale, purchase and receipt gets its number inside the same database transaction.
            The fiscal year runs July–June and resets the sequence.
          </p>
        </div>
        {sequences !== null && <Badge tone="neutral">{sequences.length} sequences</Badge>}
      </header>

      {error ? (
        <div className="rounded-md border border-danger-50 bg-danger-50 px-3.5 py-3 text-small font-medium text-danger-500">
          {error}
        </div>
      ) : null}

      <div className="grid items-start gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="surface overflow-hidden">
          <div className="border-b border-line-soft bg-ivory-50 px-5 py-3">
            <span className="eyebrow">Sequences for this fiscal year</span>
          </div>

          {sequences === null ? (
            !error && (
              <LoadingRegion label="Loading document sequences">
                <div className="divide-y divide-line-soft">
                  {[0, 1, 2].map((row) => (
                    <div
                      key={row}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                    >
                      <div className="space-y-2">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-3 w-24" />
                      </div>
                      <Skeleton className="h-5 w-20 rounded-full" />
                    </div>
                  ))}
                </div>
              </LoadingRegion>
            )
          ) : sequences.length === 0 ? (
            <p className="px-5 py-8 text-center text-small text-charcoal-500">
              No numbers allocated yet. Allocate the first one to start a sequence.
            </p>
          ) : (
            <ul className="divide-y divide-line-soft">
              {sequences.map((sequence) => (
                <li
                  key={sequence.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-semibold text-charcoal-900">
                      {DOC_LABEL[sequence.docType] ?? sequence.docType}
                    </p>
                    <p className="mt-0.5 text-[12px] text-charcoal-500">
                      {sequence.branch ? `${sequence.branch.code} · ${sequence.branch.name}` : ""} ·{" "}
                      FY {sequence.fiscalYear}
                    </p>
                  </div>
                  <div className="flex items-center gap-4">
                    <span className="font-mono text-[12px] text-charcoal-600">
                      {sequence.prefix}-{String(sequence.nextNo).padStart(sequence.padding, "0")}
                    </span>
                    <Badge tone="cobalt">Last #{sequence.nextNo}</Badge>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        {manage ? (
          <section className="surface p-6">
            <h2 className="text-h3 font-semibold text-charcoal-900">Allocate a number</h2>
            <p className="mt-1 text-small text-charcoal-600">
              This is the same call a sale or purchase will make inside its transaction.
            </p>

            <form
              className="mt-5 space-y-4"
              onSubmit={async (event) => {
                event.preventDefault();
                setBusy(true);
                setError(null);
                try {
                  const result = await documentApi.allocate({
                    branchId,
                    docType,
                    ...(padding.trim() ? { padding: Number(padding) } : {}),
                  });
                  setAllocated(result);
                  await load();
                } catch (caught) {
                  setError(messageOf(caught, "Could not allocate a number."));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <label className="block space-y-1.5">
                <span className="block text-small font-semibold text-charcoal-800">Branch</span>
                <select
                  value={branchId}
                  onChange={(event) => setBranchId(event.target.value)}
                  required
                  className="h-11 w-full rounded-md border border-line-strong bg-white px-3.5 text-[15px] text-charcoal-900 shadow-xs focus:border-cobalt-500 focus:outline-none focus:ring-4 focus:ring-cobalt-50"
                >
                  <option value="" disabled>
                    Select a branch
                  </option>
                  {branches.map((branch) => (
                    <option key={branch.id} value={branch.id}>
                      {branch.code} · {branch.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block space-y-1.5">
                <span className="block text-small font-semibold text-charcoal-800">
                  Document type
                </span>
                <select
                  value={docType}
                  onChange={(event) => setDocType(event.target.value as DocumentType)}
                  className="h-11 w-full rounded-md border border-line-strong bg-white px-3.5 text-[15px] text-charcoal-900 shadow-xs focus:border-cobalt-500 focus:outline-none focus:ring-4 focus:ring-cobalt-50"
                >
                  {types.map((type) => (
                    <option key={type.value} value={type.value}>
                      {type.label}
                    </option>
                  ))}
                </select>
              </label>

              <Field
                label="Digits"
                type="number"
                min={2}
                max={12}
                value={padding}
                onChange={(event) => setPadding(event.target.value)}
                hint="Zero-padding for the numeric part."
              />

              <Button type="submit" className="w-full" disabled={busy || !branchId}>
                {busy ? "Allocating…" : "Allocate next number"}
              </Button>
            </form>

            {allocated ? (
              <div className="mt-5 rounded-md border border-mist-200 bg-mist-100 px-4 py-3">
                <p className="eyebrow">Allocated</p>
                <p className="mt-1 font-mono text-h3 font-bold text-charcoal-900">
                  {allocated.number}
                </p>
                <p className="mt-1 text-[12px] text-charcoal-600">
                  FY {allocated.fiscalYear} · sequence row #{allocated.sequenceNo}
                </p>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="surface p-6">
            <h2 className="text-h3 font-semibold text-charcoal-900">Read-only</h2>
            <p className="mt-2 text-small text-charcoal-600">
              Your role can see numbering but cannot allocate or reconfigure sequences.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}
