"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SEARCH_DELAY_MS, SearchField } from "@/components/ui/search-field";
import { BrandLink } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Field, RequiredMark } from "@/components/ui/field";
import { LoadingSkeleton } from "@/components/ui/skeleton";
import { EyeIcon as ViewIcon, PencilIcon, PlusIcon } from "@/components/ui/icons";
import { ApiError, messageOf, request, type BusinessType } from "@/lib/api";
import { success } from "@/lib/notifications";
import { Panel } from "@/features/customer/panel";

type Pharmacy = {
  id: string;
  name: string;
  slug: string;
  businessType: BusinessType;
  createdAt: string;
  suspended: boolean;
  _count: { branches: number; users: number; saleRows: number };
};
type Directory = { total: number; rows: Pharmacy[] };
type CreatedPharmacy = { tenant: Pick<Pharmacy, "id" | "name" | "slug">; ownerEmail: string };
type Support = {
  name: string;
  branches: {
    code: string;
    name: string;
    isActive: boolean;
    _count: { saleRows: number; stockBatchRows: number };
  }[];
  audit: { action: string; createdAt: string; after: { operator: string; reason: string } }[];
};
type Selection = { action: "support" | "suspend" | "activate"; row: Pharmacy };
const businessLabels: Record<BusinessType, string> = {
  RETAIL: "Retail pharmacy",
  WHOLESALE: "Wholesale distribution",
  BOTH: "Retail + wholesale",
};
const field = "mt-2 w-full rounded-md border border-line-soft bg-white px-4 py-3";
function call<T>(token: string, body: object) {
  return request<T>("/platform", {
    body,
    headers: { Authorization: "Bearer " + token },
    redirectOn401: false,
  });
}
function EyeIcon({ off = false }: { off?: boolean }) {
  return off ? (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M10.58 10.58a2 2 0 1 0 2.83 2.83" />
      <path d="M9.88 5.09A9.77 9.77 0 0 1 12 4.86c5 0 8.27 3.11 9.54 5.89a3.02 3.02 0 0 1 0 2.5 11.83 11.83 0 0 1-4.13 4.82" />
      <path d="M6.61 6.61A11.82 11.82 0 0 0 2.46 10.75a3.02 3.02 0 0 0 0 2.5C3.73 16.03 7 19.14 12 19.14c1.42 0 2.76-.25 4-.72" />
      <path d="m2 2 20 20" />
    </svg>
  ) : (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="size-5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M2.06 12.35a1 1 0 0 1 0-.7C3.42 8.51 7.2 5 12 5c4.8 0 8.58 3.51 9.94 6.65a1 1 0 0 1 0 .7C20.58 15.49 16.8 19 12 19c-4.8 0-8.58-3.51-9.94-6.65Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

export default function PlatformPage() {
  const [token, session] = useState("");
  const [directory, show] = useState<Directory>();
  const [selection, select] = useState<Selection>();
  const [editingBusiness, setEditingBusiness] = useState<Pharmacy>();
  const [support, view] = useState<Support>();
  const [error, fail] = useState("");
  const [busy, wait] = useState(false);
  const [page, move] = useState(0);
  const [search, query] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const searchForm = useRef<HTMLFormElement>(null);
  const [pendingSearch, setPendingSearch] = useState<string>();
  const [adding, setAdding] = useState(false);
  const [created, setCreated] = useState<CreatedPharmacy>();
  useEffect(() => {
    if (!token || adding || busy || pendingSearch === undefined || pendingSearch === search) return;
    const timer = setTimeout(
      () => searchForm.current?.requestSubmit(),
      pendingSearch ? SEARCH_DELAY_MS : 0,
    );
    return () => clearTimeout(timer);
  }, [adding, busy, pendingSearch, search, token]);
  function clear() {
    session("");
    show(undefined);
    select(undefined);
    setEditingBusiness(undefined);
    view(undefined);
    query("");
    setPendingSearch(undefined);
    setAdding(false);
    setCreated(undefined);
    move(0);
  }
  useEffect(() => {
    if (!token) return;
    const timer = setTimeout(() => {
      clear();
      fail("Session expired. Sign in again.");
    }, 900000);
    return () => clearTimeout(timer);
  }, [token]);
  async function run(task: () => Promise<void>) {
    fail("");
    wait(true);
    try {
      await task();
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) clear();
      fail(messageOf(e, "Platform unavailable"));
    } finally {
      wait(false);
    }
  }
  async function list(key: string, index: number, term: string) {
    const data = await call<Directory>(key, { action: "list", page: index, search: term });
    show(data);
    move(index);
    query(term);
    select(undefined);
    view(undefined);
  }
  return (
    <main
      id="main"
      className={
        "platform min-h-screen px-4 py-10 text-charcoal-900 " + (!token ? "entry-ground" : "")
      }
    >
      <div className={"mx-auto space-y-5 " + (token ? "max-w-7xl" : "max-w-md pt-12")}>
        <BrandLink />
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="eyebrow">Platform administration</p>
            <h1 className="text-h1 font-extrabold">
              {token ? "Pharmacies" : "Super admin sign in"}
            </h1>
          </div>
          {token && (
            <div className="flex flex-wrap gap-2">
              <Button
                disabled={busy}
                leadingIcon={<PlusIcon />}
                onClick={() => {
                  fail("");
                  setAdding(true);
                }}
              >
                Add Pharmacy
              </Button>
              <Button
                disabled={busy}
                variant="mist"
                onClick={() =>
                  void run(async () => {
                    try {
                      await call(token, { action: "logout" });
                    } finally {
                      clear();
                    }
                  })
                }
              >
                Sign out
              </Button>
            </div>
          )}
        </header>
        {error && !adding && (
          <p role="alert" className="rounded-xl bg-white p-4 text-danger-500">
            {error}
          </p>
        )}
        {!token ? (
          <form
            className="surface space-y-5 p-7"
            onSubmit={(e) => {
              e.preventDefault();
              const body = Object.fromEntries(new FormData(e.currentTarget));
              void run(async () => {
                const result = await request<{ token: string }>("/platform/login", {
                  body,
                  redirectOn401: false,
                });
                session(result.token);
                await list(result.token, 0, "");
              });
            }}
          >
            <label className="block space-y-2 text-sm font-semibold">
              Platform email *
              <input className={field} type="email" name="email" autoComplete="username" required />
            </label>
            <label className="block">
              Password *
              <div className="relative mt-2">
                <input
                  className="w-full rounded-md border border-line-soft bg-white px-4 py-3 pr-11"
                  type={showPassword ? "text" : "password"}
                  name="password"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  aria-pressed={showPassword}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-md text-charcoal-500 hover:text-charcoal-800"
                >
                  <EyeIcon off={showPassword} />
                </button>
              </div>
            </label>
            <Button className="w-full" type="submit" disabled={busy}>
              Sign in
            </Button>
            <p className="text-sm text-charcoal-600">
              Restricted to platform administrators. Pharmacy owners can review access in Setup
              &amp; access.
            </p>
          </form>
        ) : (
          <>
            {created && (
              <section className="surface space-y-1 p-4" role="status">
                <h2 className="font-bold">{created.tenant.name} created</h2>
                <p className="text-small">
                  Pharmacy code <strong>{created.tenant.slug}</strong> · Owner{" "}
                  <strong>{created.ownerEmail}</strong>
                </p>
                <p className="text-small">
                  The owner can{" "}
                  <Link className="font-semibold text-cobalt-700 underline" href="/login">
                    sign in
                  </Link>{" "}
                  and complete <strong>Setup &amp; access</strong>.
                </p>
              </section>
            )}
            {adding && (
              <Panel
                title="Add Pharmacy"
                busy={busy}
                close={() => {
                  fail("");
                  setAdding(false);
                }}
              >
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const body = Object.fromEntries(new FormData(event.currentTarget));
                    void run(async () => {
                      const result = await request<CreatedPharmacy>("/platform/pharmacies", {
                        body,
                        headers: { Authorization: "Bearer " + token },
                        redirectOn401: false,
                      });
                      setCreated(result);
                      setAdding(false);
                      searchForm.current?.reset();
                      setPendingSearch(undefined);
                      success("Pharmacy created");
                      await list(token, 0, "");
                    });
                  }}
                >
                  <fieldset disabled={busy} className="grid min-w-0 gap-4 sm:grid-cols-2">
                    <Field
                      required
                      label="Pharmacy name"
                      name="businessName"
                      minLength={2}
                      maxLength={160}
                    />
                    <Field
                      required
                      label="Pharmacy code"
                      name="slug"
                      minLength={3}
                      maxLength={32}
                      pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                      hint="The owner uses this code to sign in."
                    />
                    <label className="block text-small font-semibold">
                      Business type <RequiredMark />
                      <select className={field} name="businessType" defaultValue="RETAIL" required>
                        <option value="RETAIL">Retail</option>
                        <option value="WHOLESALE">Wholesale</option>
                        <option value="BOTH">Retail and wholesale</option>
                      </select>
                    </label>
                    <Field
                      required
                      label="Owner name"
                      name="fullName"
                      minLength={2}
                      maxLength={160}
                    />
                    <Field
                      required
                      label="Owner email"
                      name="email"
                      type="email"
                      autoComplete="off"
                      maxLength={254}
                    />
                    <Field
                      required
                      label="Initial owner password"
                      name="password"
                      type="password"
                      autoComplete="new-password"
                      minLength={8}
                      maxLength={128}
                    />
                  </fieldset>
                  {error && (
                    <p role="alert" className="text-small font-medium text-danger-500">
                      {error}
                    </p>
                  )}
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="mist"
                      disabled={busy}
                      onClick={() => {
                        fail("");
                        setAdding(false);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={busy}>
                      {busy ? "Creating pharmacy…" : "Create pharmacy"}
                    </Button>
                  </div>
                </form>
              </Panel>
            )}
            {editingBusiness && (
              <Panel
                title={`Business type · ${editingBusiness.name}`}
                busy={busy}
                close={() => {
                  fail("");
                  setEditingBusiness(undefined);
                }}
              >
                <form
                  className="space-y-4"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const form = new FormData(event.currentTarget);
                    void run(async () => {
                      const result = await call<{ businessType: BusinessType }>(token, {
                        action: "business_type",
                        tenantId: editingBusiness.id,
                        businessType: form.get("businessType"),
                        reason: form.get("reason"),
                      });
                      show(
                        (current) =>
                          current && {
                            ...current,
                            rows: current.rows.map((row) =>
                              row.id === editingBusiness.id
                                ? { ...row, businessType: result.businessType }
                                : row,
                            ),
                          },
                      );
                      setEditingBusiness(undefined);
                      success("Business type updated");
                    });
                  }}
                >
                  <label className="block text-small font-semibold">
                    Business type
                    <select
                      className={field}
                      name="businessType"
                      defaultValue={editingBusiness.businessType}
                      disabled={busy}
                      required
                    >
                      {Object.entries(businessLabels).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Field
                    label="Reason for change"
                    name="reason"
                    required
                    minLength={5}
                    maxLength={200}
                    disabled={busy}
                  />
                  {error && (
                    <p role="alert" className="text-small text-danger-500">
                      {error}
                    </p>
                  )}
                  <section className="flex justify-end">
                    <Button type="submit" disabled={busy}>
                      {busy ? "Saving…" : "Save business type"}
                    </Button>
                  </section>
                </form>
              </Panel>
            )}
            {selection && (
              <form
                key={selection.row.id + selection.action}
                className="surface space-y-3 p-6"
                onSubmit={(e) => {
                  e.preventDefault();
                  const reason = new FormData(e.currentTarget).get("reason");
                  void run(async () => {
                    const result = await call<Support>(token, {
                      tenantId: selection.row.id,
                      action: selection.action,
                      reason,
                    });
                    if (selection.action === "support") {
                      view(result);
                      select(undefined);
                    } else {
                      success("Pharmacy status updated");
                      select(undefined);
                      show(undefined);
                      await list(token, page, search);
                    }
                  });
                }}
              >
                <h2 className="font-bold capitalize">
                  {selection.action} · {selection.row.name}
                </h2>
                <p>
                  {selection.action === "suspend"
                    ? "Everyone in this pharmacy will lose access, including signed-in users."
                    : selection.action === "support"
                      ? "View branch usage and access history in read-only mode."
                      : "Restore access for this pharmacy."}
                </p>
                <input
                  name="reason"
                  required
                  minLength={5}
                  maxLength={200}
                  className={field}
                  placeholder="Reason visible to the owner *"
                />
                <div className="flex gap-2">
                  <Button type="submit" disabled={busy}>
                    Confirm {selection.action}
                  </Button>
                  <Button variant="mist" onClick={() => select(undefined)} disabled={busy}>
                    Cancel
                  </Button>
                </div>
              </form>
            )}
            {support && (
              <section className="surface space-y-3 p-6">
                <h2 className="text-h3 font-bold">{support.name} · Read-only support</h2>
                {support.branches.map((b) => (
                  <p key={b.code}>
                    {b.code} · {b.name} · {b.isActive ? "Active" : "Inactive"} ·{" "}
                    {b._count.stockBatchRows} batches · {b._count.saleRows} sales
                  </p>
                ))}
                <h3 className="font-semibold">Recent platform activity</h3>
                {support.audit.map((a, i) => (
                  <p
                    className="break-words border-t border-line-soft py-2 text-small text-charcoal-600"
                    key={i}
                  >
                    {new Date(a.createdAt).toLocaleString()} · {a.action} · {a.after.operator} ·{" "}
                    {a.after.reason}
                  </p>
                ))}
                <Button variant="mist" onClick={() => view(undefined)}>
                  Close support
                </Button>
              </section>
            )}
            <section className="surface space-y-5 p-4 sm:p-6">
              <form
                ref={searchForm}
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (busy) return;
                  setPendingSearch(undefined);
                  const term = String(new FormData(e.currentTarget).get("search"));
                  void run(() => list(token, 0, term));
                }}
              >
                <SearchField
                  name="search"
                  onChange={(event) => setPendingSearch(event.target.value)}
                  className="min-w-0 flex-[1_1_220px] sm:max-w-lg"
                  placeholder="Search pharmacy name or code"
                  maxLength={64}
                />
                <Button type="submit" disabled={busy}>
                  Search
                </Button>
              </form>
              {!directory && busy && !error && (
                <LoadingSkeleton label="Loading pharmacies" columns={7} />
              )}
              {directory && (
                <>
                  <div className="overflow-x-auto rounded-lg border border-line-soft">
                    <table
                      aria-label="Pharmacies"
                      className="w-full whitespace-nowrap text-left text-sm"
                    >
                      <thead className="bg-cobalt-50 text-cobalt-700">
                        <tr>
                          {[
                            "Pharmacy",
                            "Joined",
                            "Status",
                            "Branches",
                            "Users",
                            "Sales",
                            "Actions",
                          ].map((h) => (
                            <th key={h} className="p-3">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {!directory.rows.length && (
                          <tr>
                            <td colSpan={7} className="py-12 text-center text-charcoal-600">
                              {search
                                ? "No pharmacies match your search."
                                : "No pharmacies registered yet."}
                            </td>
                          </tr>
                        )}
                        {directory.rows.map((row) => (
                          <tr key={row.id} className="border-b border-line-soft">
                            <td className="p-3">
                              <strong>{row.name}</strong>
                              <p>
                                {row.slug} · {businessLabels[row.businessType]}
                              </p>
                            </td>
                            <td className="p-3">{new Date(row.createdAt).toLocaleDateString()}</td>
                            <td className={row.suspended ? "text-danger-500" : "text-success-500"}>
                              {row.suspended ? "Suspended" : "Active"}
                            </td>
                            {[row._count.branches, row._count.users, row._count.saleRows].map(
                              (v, i) => (
                                <td className="p-3" key={i}>
                                  {v}
                                </td>
                              ),
                            )}
                            <td className="p-3 space-x-2">
                              <Button
                                variant="mist"
                                size="sm"
                                disabled={busy}
                                onClick={() => {
                                  fail("");
                                  setEditingBusiness(row);
                                }}
                                leadingIcon={<PencilIcon />}
                              >
                                Business type
                              </Button>
                              {(["support", row.suspended ? "activate" : "suspend"] as const).map(
                                (action) => (
                                  <Button
                                    key={action}
                                    variant="mist"
                                    size="sm"
                                    className="capitalize"
                                    leadingIcon={action === "support" ? <ViewIcon /> : undefined}
                                    disabled={busy}
                                    onClick={() => {
                                      view(undefined);
                                      select({ action, row });
                                      window.scrollTo(0, 0);
                                    }}
                                  >
                                    {action}
                                  </Button>
                                ),
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <footer className="flex flex-wrap items-center gap-3 text-sm">
                    <span className="mr-auto text-charcoal-600">
                      {directory.total} {directory.total === 1 ? "pharmacy" : "pharmacies"} · Page{" "}
                      {page + 1}
                    </span>
                    <Button
                      variant="mist"
                      disabled={!page || busy}
                      onClick={() => void run(() => list(token, page - 1, search))}
                    >
                      Previous
                    </Button>
                    <Button
                      disabled={busy || (page + 1) * 20 >= directory.total}
                      onClick={() => void run(() => list(token, page + 1, search))}
                    >
                      Next
                    </Button>
                  </footer>
                </>
              )}
            </section>
          </>
        )}
      </div>
    </main>
  );
}
