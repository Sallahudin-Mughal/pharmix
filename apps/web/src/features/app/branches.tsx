"use client";

import { useState } from "react";

import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { messageOf, branchApi, type Branch } from "@/lib/api";
import { useSession } from "@/features/app/session";

export function Branches() {
  const { can, activeBranch, setBranch, allBranches, branches, refresh } = useSession();
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const manage = can("branch.manage");

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Locations</p>
          <h1 className="mt-2 text-h1 font-extrabold text-charcoal-900">Branches</h1>
          <p className="mt-2 max-w-xl text-body text-charcoal-600">
            Each branch keeps its own document numbers. Staff only see the branches they are
            assigned to unless their role covers the whole pharmacy.
          </p>
        </div>
        <Badge tone="neutral">{branches.length} active</Badge>
      </header>

      {error ? <Alert tone="danger">{error}</Alert> : null}
      {notice ? <Alert tone="success">{notice}</Alert> : null}

      <div className="grid items-start gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="surface overflow-hidden">
          <div className="border-b border-line-soft bg-ivory-50 px-5 py-3">
            <span className="eyebrow">All branches</span>
          </div>

          <ul className="divide-y divide-line-soft">
            {allBranches.map((branch) => {
              const selected = branch.id === activeBranch?.id;
              return (
                <li key={branch.id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[12px] font-semibold text-charcoal-500">
                          {branch.code}
                        </span>
                        <p className="truncate text-[15px] font-semibold text-charcoal-900">
                          {branch.name}
                        </p>
                        {selected ? <Badge tone="cobalt">Working here</Badge> : null}
                        {!branch.isActive ? <Badge tone="neutral">Inactive</Badge> : null}
                      </div>
                      <p className="mt-1 text-small text-charcoal-600">
                        {branch.address || "No address recorded"}
                        {branch.phone ? ` · ${branch.phone}` : ""}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {branch.isActive && !selected ? (
                        <Button variant="mist" size="sm" onClick={() => setBranch(branch.id)}>
                          Switch
                        </Button>
                      ) : null}
                      {manage && branch.isActive ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={async () => {
                            setError(null);
                            setNotice(null);
                            try {
                              await branchApi.update(branch.id, { isActive: false });
                              setNotice(`${branch.name} deactivated.`);
                              await refresh();
                            } catch (caught) {
                              setError(messageOf(caught, "Could not deactivate the branch."));
                            }
                          }}
                        >
                          Deactivate
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>

        {manage ? (
          <CreateBranchForm
            onCreated={async (branch) => {
              setError(null);
              setNotice(`${branch.name} created.`);
              await refresh();
              setBranch(branch.id);
            }}
            onError={setError}
          />
        ) : (
          <section className="surface p-6">
            <h2 className="text-h3 font-semibold text-charcoal-900">Read-only</h2>
            <p className="mt-2 text-small text-charcoal-600">
              Your role can see branches but not create or deactivate them. Ask an owner or manager
              if a location is missing.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

function CreateBranchForm({
  onCreated,
  onError,
}: {
  onCreated: (branch: Branch) => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [address, setAddress] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);

  return (
    <form
      className="surface p-6"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        onError(null);
        try {
          const branch = await branchApi.create({
            name,
            code,
            ...(address.trim() ? { address } : {}),
            ...(phone.trim() ? { phone } : {}),
          });
          setName("");
          setCode("");
          setAddress("");
          setPhone("");
          await onCreated(branch);
        } catch (caught) {
          onError(messageOf(caught, "Could not create the branch."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="text-h3 font-semibold text-charcoal-900">Add a branch</h2>
      <p className="mt-1 text-small text-charcoal-600">
        The code is short, uppercase and appears in document numbers.
      </p>

      <div className="mt-5 space-y-4">
        <Field
          label="Branch name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="Al-Shifa DHA"
          required
          minLength={2}
        />
        <Field
          label="Branch code"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          placeholder="LHR2"
          hint="2–8 letters/numbers, starting with a letter."
          required
          pattern="[A-Za-z][A-Za-z0-9]{1,7}"
        />
        <Field
          label="Address"
          value={address}
          onChange={(event) => setAddress(event.target.value)}
          placeholder="DHA Phase 5, Lahore"
        />
        <Field
          label="Phone"
          value={phone}
          onChange={(event) => setPhone(event.target.value)}
          placeholder="+92 42 111 000 112"
        />
      </div>

      <Button type="submit" className="mt-5 w-full" disabled={busy || !name.trim() || !code.trim()}>
        {busy ? "Creating…" : "Create branch"}
      </Button>
    </form>
  );
}
