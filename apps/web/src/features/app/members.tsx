"use client";
import { success } from "@/lib/notifications";

import { useCallback, useEffect, useState } from "react";

import { Alert } from "@/components/ui/alert";
import { LoadingRegion, Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import {
  messageOf,
  memberApi,
  roleApi,
  type Member,
  type RoleInfo,
  type UserRole,
} from "@/lib/api";
import { useSession } from "./session";
import { initials, ROLE_LABEL } from "./staff";

const ROLE_TONE: Record<string, "cobalt" | "success" | "neutral"> = {
  OWNER: "cobalt",
  MANAGER: "success",
};

const DATE_FORMAT = new Intl.DateTimeFormat("en-PK", {
  day: "2-digit",
  month: "short",
  year: "numeric",
});

function formatDate(value: string | null): string {
  if (!value) return "Never";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Never" : DATE_FORMAT.format(date);
}

export function Members() {
  const { user, can, branches } = useSession();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [memberResult, roleResult] = await Promise.all([
        memberApi.list(),
        roleApi.list().catch(() => ({ roles: [], permissions: [] })),
      ]);
      setMembers(memberResult.members);
      setRoles(roleResult.roles);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught, "Could not load staff."));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const isOwner = user?.role === "OWNER";

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Team</p>
          <h1 className="mt-2 text-h1 font-extrabold text-charcoal-900">Staff &amp; access</h1>
          <p className="mt-2 max-w-xl text-body text-charcoal-600">
            Everyone here belongs to this pharmacy. Roles decide which screens and actions are
            available; branch access decides where they can work.
          </p>
        </div>
        {members !== null && <Badge tone="neutral">{members.length} accounts</Badge>}
      </header>

      {error ? <Alert tone="danger">{error}</Alert> : null}

      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[1.25fr_0.75fr]">
        <section className="surface overflow-hidden">
          <div className="hidden grid-cols-[1.5fr_0.9fr_0.9fr_1fr] gap-4 border-b border-line-soft bg-ivory-50 px-5 py-3 sm:grid">
            <span className="eyebrow">Member</span>
            <span className="eyebrow">Role</span>
            <span className="eyebrow">Branches</span>
            <span className="eyebrow">Last sign-in</span>
          </div>

          {members === null && !error ? (
            <LoadingRegion label="Loading members">
              <div className="divide-y divide-line-soft">
                {[0, 1, 2, 3].map((row) => (
                  <div
                    key={row}
                    className="grid grid-cols-1 items-center gap-4 px-5 py-4 sm:grid-cols-[1.5fr_0.9fr_0.9fr_1fr]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Skeleton className="size-9 shrink-0 rounded-full" />
                      <Skeleton className="h-3.5 w-28 max-w-full" />
                    </div>
                    <Skeleton className="hidden h-5 w-3/5 rounded-full sm:block" />
                    <Skeleton className="hidden h-3 w-3/4 sm:block" />
                    <Skeleton className="hidden h-3 w-2/3 sm:block" />
                  </div>
                ))}
              </div>
            </LoadingRegion>
          ) : null}

          <ul className="divide-y divide-line-soft">
            {(members ?? []).map((member) => (
              <li
                key={member.id}
                className="grid gap-3 px-5 py-4 sm:grid-cols-[1.5fr_0.9fr_0.9fr_1fr] sm:items-center sm:gap-4"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className="flex size-9 shrink-0 items-center justify-center rounded-pill bg-ivory-200 text-[12px] font-bold text-charcoal-700"
                    aria-hidden="true"
                  >
                    {initials(member.fullName)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[15px] font-semibold text-charcoal-900 [overflow-wrap:anywhere]">
                      {member.fullName}
                      {member.id === user?.id ? (
                        <span className="ml-2 text-[11px] font-medium text-charcoal-500">you</span>
                      ) : null}
                    </p>
                    <p className="text-[12px] text-charcoal-500 [overflow-wrap:anywhere]">
                      {member.email}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {isOwner && member.id !== user?.id ? (
                    <select
                      aria-label={`Role for ${member.fullName}`}
                      value={member.role}
                      onChange={async (event) => {
                        const role = event.target.value as UserRole;
                        setError(null);

                        try {
                          await memberApi.update(member.id, { role });
                          success(`${member.fullName} is now ${ROLE_LABEL[role]}.`);
                          await load();
                        } catch (caught) {
                          setError(messageOf(caught, "Could not change the role."));
                        }
                      }}
                      className="h-8 rounded-md border border-line-strong bg-white px-2 text-[12px] font-semibold text-charcoal-800 focus:border-cobalt-500 focus:outline-none"
                    >
                      {roles
                        .filter((role) => role.role !== "SUPER_ADMIN")
                        .map((role) => (
                          <option key={role.role} value={role.role}>
                            {role.label}
                          </option>
                        ))}
                    </select>
                  ) : (
                    <Badge tone={ROLE_TONE[member.role] ?? "neutral"}>
                      {ROLE_LABEL[member.role] ?? member.role}
                    </Badge>
                  )}
                  {member.status !== "ACTIVE" ? (
                    <Badge tone="neutral">{titleCase(member.status)}</Badge>
                  ) : null}
                </div>

                <div className="flex flex-wrap gap-1">
                  {member.branchAccess && member.branchAccess.length > 0 ? (
                    member.branchAccess.map(({ branch }) => (
                      <span
                        key={branch.id}
                        className="rounded-xs bg-ivory-200 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-charcoal-700"
                      >
                        {branch.code}
                      </span>
                    ))
                  ) : (
                    <span className="text-small text-charcoal-500">All branches</span>
                  )}
                </div>

                <div className="text-small tabular text-charcoal-600">
                  {formatDate(member.lastLoginAt)}
                </div>
              </li>
            ))}
          </ul>

          {members?.length === 0 ? (
            <p className="px-5 py-8 text-center text-small text-charcoal-500">
              No staff accounts yet.
            </p>
          ) : null}
        </section>

        {can("member.invite") ? (
          <InviteForm
            roles={roles}
            branches={branches}
            canInviteOwner={isOwner}
            onInvited={async (message) => {
              success(message);
              await load();
            }}
            onError={setError}
          />
        ) : (
          <section className="surface p-6">
            <h2 className="text-h3 font-semibold text-charcoal-900">Read-only</h2>
            <p className="mt-2 text-small text-charcoal-600">
              Your role can see the team but cannot invite or change access.
            </p>
          </section>
        )}
      </div>
    </div>
  );
}

function InviteForm({
  roles,
  branches,
  canInviteOwner,
  onInvited,
  onError,
}: {
  roles: RoleInfo[];
  branches: Array<{ id: string; code: string; name: string }>;
  canInviteOwner: boolean;
  onInvited: (message: string) => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<UserRole>("CASHIER");
  const [branchIds, setBranchIds] = useState<string[]>(branches.map((branch) => branch.id));
  const [busy, setBusy] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);

  useEffect(() => {
    setBranchIds((current) => (current.length > 0 ? current : branches.map((branch) => branch.id)));
  }, [branches]);

  const availableRoles = (roles.length > 0 ? roles.map((entry) => entry.role) : [])
    .filter((entry) => entry !== "SUPER_ADMIN")
    .filter((entry) => entry !== "OWNER" || canInviteOwner);

  return (
    <form
      className="surface p-6"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        onError(null);
        setDevLink(null);
        try {
          const result = await memberApi.invite({
            fullName,
            email,
            role,
            branchIds,
          });
          setFullName("");
          setEmail("");
          setRole("CASHIER");
          setDevLink(
            result.devToken
              ? `${window.location.origin}/accept-invite?token=${encodeURIComponent(result.devToken)}`
              : null,
          );
          await onInvited(`${result.member.fullName} was invited.`);
        } catch (caught) {
          onError(messageOf(caught, "Could not send the invitation."));
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2 className="text-h3 font-semibold text-charcoal-900">Invite staff</h2>
      <p className="mt-1 text-small text-charcoal-600">
        They receive a single-use link to set a password. Nothing is shared until they accept.
      </p>

      <div className="mt-5 space-y-4">
        <Field
          label="Full name"
          value={fullName}
          onChange={(event) => setFullName(event.target.value)}
          placeholder="Sana Malik"
          required
          minLength={2}
        />
        <Field
          label="Email"
          type="email"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="sana@alshifa.test"
          required
        />

        <label className="block space-y-1.5">
          <span className="block text-small font-semibold text-charcoal-800">Role</span>
          <select
            value={role}
            onChange={(event) => setRole(event.target.value as UserRole)}
            className="h-11 w-full rounded-md border border-line-strong bg-white px-3.5 text-[15px] text-charcoal-900 shadow-xs focus:border-cobalt-500 focus:outline-none focus:ring-4 focus:ring-cobalt-50"
          >
            {(availableRoles.length > 0
              ? availableRoles
              : (["CASHIER", "PHARMACIST", "SALESMAN", "DELIVERY"] as UserRole[])
            ).map((value) => (
              <option key={value} value={value}>
                {ROLE_LABEL[value]}
              </option>
            ))}
          </select>
        </label>

        <fieldset className="space-y-2">
          <legend className="text-small font-semibold text-charcoal-800">Branch access</legend>
          {branches.map((branch) => {
            const checked = branchIds.includes(branch.id);
            return (
              <label
                key={branch.id}
                className="flex items-center gap-2.5 text-small text-charcoal-700"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(event) =>
                    setBranchIds((current) =>
                      event.target.checked
                        ? [...current, branch.id]
                        : current.filter((id) => id !== branch.id),
                    )
                  }
                  className="size-4 accent-cobalt-500"
                />
                <span className="font-mono text-[12px] text-charcoal-500">{branch.code}</span>
                {branch.name}
              </label>
            );
          })}
        </fieldset>
      </div>

      <Button
        type="submit"
        className="mt-5 w-full"
        disabled={busy || !fullName.trim() || !email.trim() || branchIds.length === 0}
      >
        {busy ? "Sending…" : "Send invitation"}
      </Button>

      {devLink ? (
        <div className="mt-4 rounded-md border border-mist-200 bg-mist-100 px-3.5 py-3">
          <p className="eyebrow">Development invite link</p>
          <a
            href={devLink}
            className="mt-1 block break-all text-[12px] font-semibold text-cobalt-700 underline"
          >
            {devLink}
          </a>
        </div>
      ) : null}
    </form>
  );
}

function titleCase(value: string): string {
  return value.charAt(0) + value.slice(1).toLowerCase();
}
