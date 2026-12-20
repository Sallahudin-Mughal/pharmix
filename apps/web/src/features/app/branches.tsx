"use client";

import { Fragment, useState, type FormEvent } from "react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { EyeIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import { useSession } from "@/features/app/session";
import { branchApi, messageOf, type Branch } from "@/lib/api";
import { success } from "@/lib/notifications";
import { Panel } from "../customer/panel";

type BranchAction = { kind: "create" } | { kind: "view" | "edit" | "delete"; branch: Branch };

export function Branches() {
  const { can, activeBranch, setBranch, allBranches, branches, refresh } = useSession();
  const [action, setAction] = useState<BranchAction>();
  const manage = can("branch.manage");

  return (
    <section className="space-y-6" aria-label="Branches">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-h1 font-extrabold text-charcoal-900">Branches</h1>
        <section className="flex flex-wrap items-center gap-3" aria-label="Branch controls">
          <Badge tone="neutral">{branches.length} active</Badge>
          {manage && (
            <Button
              leadingIcon={<PlusIcon className="size-5" />}
              onClick={() => setAction({ kind: "create" })}
            >
              Add branch
            </Button>
          )}
        </section>
      </header>

      <section className="surface overflow-hidden" aria-label="All branches">
        {allBranches.length ? (
          <ul className="divide-y divide-line-soft">
            {allBranches.map((branch) => {
              const selected = branch.id === activeBranch?.id;
              return (
                <li
                  key={branch.id}
                  className="flex flex-wrap items-center justify-between gap-4 px-5 py-4"
                >
                  <section className="min-w-0" aria-label={branch.name}>
                    <p className="break-words font-semibold text-charcoal-900">{branch.name}</p>
                    <p className="text-small text-charcoal-600">
                      <strong className="font-mono">{branch.code}</strong>
                      {selected ? " · Working here" : !branch.isActive ? " · Inactive" : ""}
                    </p>
                    {(branch.address || branch.phone) && (
                      <p className="break-words text-small text-charcoal-600">
                        {[branch.address, branch.phone].filter(Boolean).join(" · ")}
                      </p>
                    )}
                  </section>

                  <section
                    className="flex flex-wrap items-center gap-2"
                    aria-label={`Actions for ${branch.name}`}
                  >
                    {branch.isActive && !selected && (
                      <Button variant="mist" size="sm" onClick={() => setBranch(branch.id)}>
                        Switch
                      </Button>
                    )}
                    <Button
                      variant="mist"
                      size="sm"
                      className="size-11 p-0"
                      title="View branch"
                      aria-label={`View ${branch.name}`}
                      onClick={() => setAction({ kind: "view", branch })}
                    >
                      <EyeIcon className="size-5" />
                    </Button>
                    {manage && (
                      <>
                        <Button
                          variant="mist"
                          size="sm"
                          className="size-11 p-0"
                          title="Edit branch"
                          aria-label={`Edit ${branch.name}`}
                          onClick={() => setAction({ kind: "edit", branch })}
                        >
                          <PencilIcon className="size-5" />
                        </Button>
                        {branch.isActive && (
                          <Button
                            variant="mist"
                            size="sm"
                            className="size-11 p-0 text-danger-500 hover:border-danger-500 hover:bg-danger-50"
                            title="Delete branch"
                            aria-label={`Delete ${branch.name}`}
                            onClick={() => setAction({ kind: "delete", branch })}
                          >
                            <TrashIcon className="size-5" />
                          </Button>
                        )}
                      </>
                    )}
                  </section>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-6 text-small text-charcoal-600">No branches available.</p>
        )}
      </section>

      {action && (
        <BranchDialog
          action={action}
          close={() => setAction(undefined)}
          onSaved={async (branch) => {
            await refresh();
            if (action.kind === "create") setBranch(branch.id);
            setAction(undefined);
            success(
              action.kind === "delete"
                ? "Branch deactivated"
                : action.kind === "create"
                  ? "Branch created"
                  : "Branch updated",
            );
          }}
        />
      )}
    </section>
  );
}

function BranchDialog({
  action,
  close,
  onSaved,
}: {
  action: BranchAction;
  close: () => void;
  onSaved: (branch: Branch) => Promise<void>;
}) {
  const branch = action.kind === "create" ? undefined : action.branch;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(work: () => Promise<Branch>) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSaved(await work());
    } catch (caught) {
      setError(messageOf(caught, "Could not update the branch."));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const input = {
      name: String(form.get("name")).trim(),
      code: String(form.get("code")).trim().toUpperCase(),
      address: String(form.get("address")).trim(),
      phone: String(form.get("phone")).trim(),
    };
    if (input.name.length < 2) {
      setError("Enter a branch name with at least two characters.");
      return;
    }
    await save(() =>
      branch
        ? branchApi.update(branch.id, {
            ...input,
            ...(branch.isActive ? {} : { isActive: form.has("isActive") }),
          })
        : branchApi.create(input),
    );
  }

  if (action.kind === "view") {
    const fields = [
      ["Branch code", action.branch.code],
      ["Status", action.branch.isActive ? "Active" : "Inactive"],
      ["Address", action.branch.address || "Not recorded"],
      ["Phone", action.branch.phone || "Not recorded"],
    ];
    return (
      <Panel title={action.branch.name} close={close}>
        <dl className="grid gap-x-4 gap-y-3 sm:grid-cols-[auto_minmax(0,1fr)]">
          {fields.map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-small font-semibold text-charcoal-600">{label}</dt>
              <dd className="mt-1 break-words text-charcoal-900">{value}</dd>
            </Fragment>
          ))}
        </dl>
      </Panel>
    );
  }

  if (action.kind === "delete") {
    return (
      <Panel title={`Delete ${action.branch.name}?`} close={close} busy={busy}>
        <p>
          The branch will become inactive and disappear from the branch switcher. Its past invoices
          and records will stay available. You can reactivate it from Edit.
        </p>
        {error && <Alert tone="danger">{error}</Alert>}
        <section className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" disabled={busy} onClick={close}>
            Cancel
          </Button>
          <Button
            className="bg-none bg-danger-500"
            disabled={busy}
            onClick={() => void save(() => branchApi.remove(action.branch.id))}
          >
            {busy ? "Deleting…" : "Delete branch"}
          </Button>
        </section>
      </Panel>
    );
  }

  return (
    <Panel title={branch ? "Edit branch" : "Add branch"} close={close} busy={busy}>
      <form onSubmit={submit}>
        <fieldset disabled={busy} className="space-y-4">
          <Field
            label="Branch name"
            name="name"
            defaultValue={branch?.name}
            required
            minLength={2}
            maxLength={120}
          />
          <Field
            label="Branch code"
            name="code"
            className="uppercase"
            defaultValue={branch?.code}
            hint="Use 2–8 letters or numbers, starting with a letter."
            required
            pattern="[A-Za-z][A-Za-z0-9]{1,7}"
          />
          <Field
            label="Address"
            name="address"
            defaultValue={branch?.address ?? ""}
            maxLength={400}
          />
          <Field
            label="Phone"
            name="phone"
            type="tel"
            defaultValue={branch?.phone ?? ""}
            maxLength={32}
          />
          {branch && !branch.isActive && (
            <label className="flex items-center gap-2 text-small font-medium">
              <input type="checkbox" name="isActive" /> Reactivate branch
            </label>
          )}
          {error && <Alert tone="danger">{error}</Alert>}
          <section className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={close}>
              Cancel
            </Button>
            <Button type="submit">
              {busy ? "Saving…" : branch ? "Save changes" : "Create branch"}
            </Button>
          </section>
        </fieldset>
      </form>
    </Panel>
  );
}
