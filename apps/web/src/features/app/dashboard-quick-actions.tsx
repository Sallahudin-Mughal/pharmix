"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatPKR } from "@pharmix/shared";

import { Button, buttonClass } from "@/components/ui/button";
import { ArrowRightIcon } from "@/components/ui/icons";
import { SearchField } from "@/components/ui/search-field";
import { messageOf, request } from "@/lib/api";

import { useSession } from "./session";

type RetailReceipt = { id: string; number: string; createdAt: string; totalPaisa: number };
type WholesaleInvoice = { id: string; number: string; customer: { name: string } | null };
type InvoiceRow = { id: string; number: string; detail: string };

const when = (value: string) =>
  new Date(value).toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "2-digit" });

export function DashboardQuickActions({ branch }: { branch?: string }) {
  const { can, features } = useSession();
  const router = useRouter();
  const wholesale = features["wholesale.invoicing"];
  const retail = features["retail.pos"];
  const canInvoice = can("sale.create") && (wholesale || retail);
  const [query, setQuery] = useState("");
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [focused, setFocused] = useState(false);
  const blurTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    if (!branch || !canInvoice) return;
    let live = true;
    setLoading(true);
    const path = wholesale
      ? `/wholesale/${branch}/returns?q=${encodeURIComponent(query)}`
      : `/pos/${branch}/receipts?q=${encodeURIComponent(query)}`;
    const timer = setTimeout(
      () =>
        request<{ invoices: WholesaleInvoice[] } | RetailReceipt[]>(path)
          .then((data) => {
            if (!live) return;
            const next: InvoiceRow[] = wholesale
              ? (data as { invoices: WholesaleInvoice[] }).invoices.map((invoice) => ({
                  id: invoice.id,
                  number: invoice.number,
                  detail: invoice.customer?.name ?? "Wholesale invoice",
                }))
              : (data as RetailReceipt[]).map((receipt) => ({
                  id: receipt.id,
                  number: receipt.number,
                  detail: `${when(receipt.createdAt)} · ${formatPKR(BigInt(receipt.totalPaisa))}`,
                }));
            setRows(next);
            setError("");
          })
          .catch((cause) => {
            if (live) {
              setRows([]);
              setError(messageOf(cause, "Invoice search unavailable"));
            }
          })
          .finally(() => {
            if (live) setLoading(false);
          }),
      query ? 220 : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [branch, canInvoice, query, wholesale]);

  useEffect(() => () => clearTimeout(blurTimer.current), []);

  if (!canInvoice) return null;

  const open = (id: string) => {
    setFocused(false);
    router.push(
      wholesale
        ? `/app/wholesale?tab=returns&sale=${encodeURIComponent(id)}`
        : `/app/pos?receipt=${encodeURIComponent(id)}`,
    );
  };

  return (
    <section className="surface p-4" aria-label="Dashboard quick actions">
      <div className="flex flex-wrap items-end gap-3">
        <div className="flex flex-wrap gap-2">
          <Link
            href={wholesale ? "/app/wholesale" : "/app/pos?view=receipts"}
            className={buttonClass("primary", "sm")}
          >
            Invoices <ArrowRightIcon className="size-4" />
          </Link>
          <Link
            href={wholesale ? "/app/wholesale?tab=returns" : "/app/pos?view=receipts"}
            className={buttonClass("mist", "sm")}
          >
            Returns <ArrowRightIcon className="size-4" />
          </Link>
        </div>
        <div className="relative min-w-[240px] flex-1">
          <SearchField
            aria-label="Search invoices by number"
            placeholder="Search invoice number…"
            maxLength={100}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onFocus={() => {
              clearTimeout(blurTimer.current);
              setFocused(true);
            }}
            onBlur={() => {
              blurTimer.current = setTimeout(() => setFocused(false), 120);
            }}
            hint={loading ? "…" : undefined}
          />
          {focused && (query || rows.length > 0) && (
            <ul className="absolute inset-x-0 top-full z-20 mt-1 max-h-72 overflow-auto rounded-lg border border-line-soft bg-white p-1 shadow-lg">
              {error ? <li className="px-3 py-2 text-small text-danger-500">{error}</li> : null}
              {rows.map((row) => (
                <li key={row.id}>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="w-full justify-between"
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => open(row.id)}
                  >
                    <span className="font-semibold">{row.number}</span>
                    <span className="text-small text-charcoal-500">{row.detail}</span>
                  </Button>
                </li>
              ))}
              {!error && !rows.length && !loading ? (
                <li className="px-3 py-2 text-small text-charcoal-500">No invoices found.</li>
              ) : null}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
