"use client";

import { success } from "@/lib/notifications";

import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { Avatar } from "@astryxdesign/core/Avatar";
import { Badge } from "@astryxdesign/core/Badge";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Card } from "@astryxdesign/core/Card";
import { CheckboxList, CheckboxListItem } from "@astryxdesign/core/CheckboxList";
import { FormLayout } from "@astryxdesign/core/FormLayout";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack, VStack } from "@astryxdesign/core/Layout";
import { Selector } from "@astryxdesign/core/Selector";
import { Skeleton } from "@astryxdesign/core/Skeleton";
import { pixel, proportional, Table, type TableColumn } from "@astryxdesign/core/Table";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { InternationalizationProvider } from "@astryxdesign/core/i18n";
import { Theme } from "@astryxdesign/core/theme";
import { Token } from "@astryxdesign/core/Token";
import "@astryxdesign/core/reset.css";
import "@astryxdesign/core/astryx.css";
import { defaultThemeSlug, themes } from "@/astryx-themes";
import { Button as ActionButton, buttonClass } from "@/components/ui/button";
import { CopyIcon, PencilIcon, PlusIcon, TrashIcon } from "@/components/ui/icons";
import { SearchField, useLocalSearch } from "@/components/ui/search-field";
import { Panel } from "@/features/customer/panel";
import {
  messageOf,
  memberApi,
  roleApi,
  type Member,
  type RoleInfo,
  type UserRole,
  type UserStatus,
} from "@/lib/api";
import { useSession } from "./session";
import { ROLE_LABEL } from "./staff";

const FALLBACK_ROLES: UserRole[] = [
  "OWNER",
  "MANAGER",
  "CASHIER",
  "PHARMACIST",
  "SALESMAN",
  "DELIVERY",
];

const ROLE_COLOR: Record<UserRole, "blue" | "green" | "gray"> = {
  OWNER: "blue",
  MANAGER: "green",
  PHARMACIST: "gray",
  CASHIER: "gray",
  SALESMAN: "gray",
  DELIVERY: "gray",
  SUPER_ADMIN: "blue",
};

const STATUS_LABEL: Record<UserStatus, string> = {
  ACTIVE: "Active",
  INVITED: "Invited",
  SUSPENDED: "Suspended",
};

const STATUS_COLOR: Record<UserStatus, "green" | "yellow" | "red"> = {
  ACTIVE: "green",
  INVITED: "yellow",
  SUSPENDED: "red",
};

const STATUS_OPTIONS = [
  { label: "All statuses", value: "all" },
  { label: "Active", value: "ACTIVE" },
  { label: "Invited", value: "INVITED" },
  { label: "Suspended", value: "SUSPENDED" },
];

const controlClass =
  "rounded-md !border !border-line-strong !bg-white focus-within:!border-cobalt-500";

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

type MemberRow = Member & Record<string, unknown>;
type StaffDialog =
  | { kind: "invite" }
  | { kind: "edit" | "delete"; member: Member }
  | { kind: "link"; name: string; url: string };
type BranchOption = { id: string; code: string; name: string };
type RoleOption = { label: string; value: UserRole };

const iconButtonClass =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-md transition [-webkit-tap-highlight-color:transparent] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-cobalt-500";

export function Members() {
  const { user, can, branches } = useSession();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [error, setError] = useState<string | null>(null);
  const search = useLocalSearch();
  const [status, setStatus] = useState("all");
  const [dialog, setDialog] = useState<StaffDialog | null>(null);
  const [copying, setCopying] = useState(false);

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
  const canInvite = can("member.invite");
  const canManage = isOwner && can("member.manage");

  const roleOptions = (roles.length > 0 ? roles.map((role) => role.role) : FALLBACK_ROLES)
    .filter((role) => role !== "SUPER_ADMIN")
    .map((role) => ({ label: ROLE_LABEL[role] ?? role, value: role }));

  const closeDialog = () => setDialog(null);
  const staffChanged = (message: string) => {
    success(message);
    void load();
  };
  const canCopyInvite = (member: Member) =>
    canInvite && member.status === "INVITED" && (member.role !== "OWNER" || isOwner);

  async function copyInvite(member: Member) {
    if (copying) return;
    setCopying(true);
    setError(null);
    try {
      const { inviteUrl } = await memberApi.renewInvite(member.id);
      try {
        await navigator.clipboard.writeText(inviteUrl);
        success("New invitation link copied.");
      } catch {
        setDialog({ kind: "link", name: member.fullName, url: inviteUrl });
      }
    } catch (caught) {
      setError(messageOf(caught, "Could not create a new invitation link."));
    } finally {
      setCopying(false);
    }
  }

  const rows: MemberRow[] = (members ?? [])
    .filter(
      (member) =>
        (status === "all" || member.status === status) &&
        `${member.fullName} ${member.email}`.toLowerCase().includes(search.term),
    )
    .map((member) => ({ ...member }));

  const columns: TableColumn<MemberRow>[] = [
    {
      key: "member",
      header: "Member",
      width: proportional(1, { minWidth: 180 }),
      renderCell: (member) => (
        <HStack gap={2} wrap="nowrap">
          <Avatar name={member.fullName} size={32} shape="circle" />
          <VStack gap={0}>
            <HStack gap={1} vAlign="center" wrap="wrap">
              <Text weight="semibold" wordBreak="break-word">
                {member.fullName}
              </Text>
              {member.id === user?.id ? <Token label="You" size="sm" color="gray" /> : null}
            </HStack>
            <Text type="supporting" color="secondary" wordBreak="break-all">
              {member.email}
            </Text>
          </VStack>
        </HStack>
      ),
    },
    {
      key: "role",
      header: "Role",
      width: pixel(150),
      renderCell: (member) => (
        <Token
          label={ROLE_LABEL[member.role] ?? member.role}
          size="sm"
          color={ROLE_COLOR[member.role]}
        />
      ),
    },
    {
      key: "status",
      header: "Status",
      width: pixel(108),
      renderCell: (member) => (
        <Token label={STATUS_LABEL[member.status]} size="sm" color={STATUS_COLOR[member.status]} />
      ),
    },
    {
      key: "branches",
      header: "Branches",
      width: pixel(108),
      renderCell: (member) =>
        member.branchAccess && member.branchAccess.length > 0 ? (
          <HStack gap={1} wrap="wrap">
            {member.branchAccess.map(({ branch }) => (
              <Token key={branch.id} label={branch.code} size="sm" color="gray" />
            ))}
          </HStack>
        ) : (
          <Text type="supporting" color="secondary">
            All branches
          </Text>
        ),
    },
    {
      key: "lastLoginAt",
      header: "Last sign-in",
      width: pixel(104),
      renderCell: (member) => (
        <Text type="supporting" color="secondary" hasTabularNumbers>
          {formatDate(member.lastLoginAt)}
        </Text>
      ),
    },
  ];

  if (canManage || canInvite) {
    columns.push({
      key: "actions",
      header: "Actions",
      width: pixel(canManage && canInvite ? 160 : canManage ? 108 : 72),
      renderCell: (member) =>
        member.id !== user?.id && member.role !== "SUPER_ADMIN" ? (
          <HStack gap={1} wrap="nowrap">
            {canCopyInvite(member) && (
              <button
                type="button"
                disabled={copying}
                aria-label={`Copy new invitation link for ${member.fullName}`}
                title="Copy a new link and invalidate the previous invitation link"
                className={`${iconButtonClass} bg-cobalt-50 text-cobalt-700 hover:bg-cobalt-100 disabled:opacity-50`}
                onClick={() => void copyInvite(member)}
              >
                <CopyIcon width={24} height={24} />
              </button>
            )}
            {canManage && (
              <button
                type="button"
                aria-label={`Edit ${member.fullName}`}
                title="Edit staff"
                className={`${iconButtonClass} bg-cobalt-50 text-cobalt-700 hover:bg-cobalt-100`}
                onClick={() => setDialog({ kind: "edit", member })}
              >
                <PencilIcon />
              </button>
            )}
            {canManage && member.role !== "OWNER" && (
              <button
                type="button"
                aria-label={`Delete ${member.fullName}`}
                title="Delete staff"
                className={`${iconButtonClass} bg-red-50 text-red-700 hover:bg-red-100`}
                onClick={() => setDialog({ kind: "delete", member })}
              >
                <TrashIcon />
              </button>
            )}
          </HStack>
        ) : null,
    });
  }

  return (
    <Theme theme={themes[defaultThemeSlug]}>
      <VStack gap={5}>
        <header className="flex flex-wrap items-center justify-between gap-3">
          <VStack gap={1}>
            <Text type="label" color="secondary" weight="semibold">
              Team
            </Text>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading
                level={1}
                type="display-2"
                weight="bold"
                className="!text-h1 !font-extrabold tracking-tight"
              >
                Staff &amp; access
              </Heading>
              {members !== null ? (
                <Badge label={`${members.length} accounts`} variant="neutral" />
              ) : null}
            </HStack>
            <Text as="p" color="secondary" className="max-w-prose text-body text-charcoal-600">
              Manage staff roles and see which branches each teammate can access.
              {!canInvite && !canManage && " Your role has view-only access."}
            </Text>
          </VStack>
          {canInvite && (
            <ActionButton
              leadingIcon={<PlusIcon width={18} height={18} />}
              onClick={() => setDialog({ kind: "invite" })}
            >
              Invite staff
            </ActionButton>
          )}
        </header>

        {error ? (
          <Banner
            status="error"
            title="Staff update needed"
            description={error}
            container="section"
            isDismissable
            dismissLabel="Dismiss message"
            onDismiss={() => setError(null)}
          />
        ) : null}

        <section aria-labelledby="staff-directory" className="surface min-w-0">
          <VStack gap={3} padding={4} className="border-b border-line-soft">
            <Heading
              id="staff-directory"
              level={2}
              type="display-3"
              weight="semibold"
              className="!text-h3 !font-bold"
            >
              Staff directory
            </Heading>
            {members !== null && members.length > 0 && (
              <HStack gap={2} wrap="wrap" vAlign="center">
                <SearchField
                  aria-label="Search staff by name or email"
                  placeholder="Search name or email"
                  value={search.query}
                  onChange={(event) => search.search(event.target.value)}
                  className="w-full sm:w-64"
                />
                <Selector
                  label="Filter by staff status"
                  isLabelHidden
                  options={STATUS_OPTIONS}
                  value={status}
                  onChange={(value) => setStatus(value ?? "all")}
                  width={148}
                  controlClassName={controlClass}
                />
                {(search.term || status !== "all") && (
                  <output className="text-small text-charcoal-600 sm:ml-auto">
                    {rows.length} of {members.length} accounts
                  </output>
                )}
              </HStack>
            )}
            {rows.length > 0 && (
              <Text type="supporting" color="secondary" className="sm:hidden">
                Scroll the table to see all columns.
              </Text>
            )}
          </VStack>

          {members === null && !error ? <LoadingMembers /> : null}

          {members !== null ? (
            <Table
              data={rows}
              columns={columns}
              idKey="id"
              hasHover
              dividers="rows"
              density="balanced"
              verticalAlign="middle"
              textOverflow="wrap"
              emptyState={
                <VStack gap={1} padding={5} hAlign="center">
                  <Text weight="semibold">
                    {members.length ? "No accounts match your filters" : "No staff accounts yet"}
                  </Text>
                  {members.length > 0 && (
                    <Button
                      label="Clear filters"
                      variant="ghost"
                      className={buttonClass("ghost", "sm")}
                      onClick={() => {
                        search.search("");
                        setStatus("all");
                      }}
                    />
                  )}
                </VStack>
              }
            />
          ) : null}
        </section>

        {canInvite && dialog?.kind === "invite" && (
          <StaffForm
            roles={roleOptions.filter(({ value }) => value !== "OWNER" || isOwner)}
            branches={branches}
            close={closeDialog}
            onSaved={staffChanged}
          />
        )}
        {canInvite && dialog?.kind === "link" && (
          <Panel title="New invitation link" close={closeDialog}>
            <InvitationLink inviteUrl={dialog.url} fullName={dialog.name} />
          </Panel>
        )}
        {canManage && dialog?.kind === "edit" && (
          <StaffForm
            member={dialog.member}
            roles={roleOptions}
            branches={branches}
            close={closeDialog}
            onSaved={staffChanged}
          />
        )}
        {canManage && dialog?.kind === "delete" && (
          <DeleteMember member={dialog.member} close={closeDialog} onDeleted={staffChanged} />
        )}
      </VStack>
    </Theme>
  );
}

function InvitationLink({ inviteUrl, fullName }: { inviteUrl: string; fullName: string }) {
  const fieldId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [feedback, setFeedback] = useState("");

  useEffect(() => {
    input.current?.focus();
  }, []);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setFeedback("Link copied.");
    } catch {
      input.current?.focus();
      input.current?.select();
      setFeedback("Link selected. Use your device's Copy command.");
    }
  }

  return (
    <Card variant="blue" padding={4}>
      <VStack gap={3}>
        <Text as="p" type="supporting">
          Share this single-use link with {fullName} so they can set their password.
        </Text>
        <label htmlFor={fieldId} className="text-small font-semibold">
          Invitation link
        </label>
        <section className="flex items-center gap-2">
          <input
            ref={input}
            id={fieldId}
            value={inviteUrl}
            readOnly
            onFocus={(event) => event.currentTarget.select()}
            className="h-11 min-w-0 flex-1 rounded-md border border-line-strong bg-white px-3 text-small focus-visible:outline focus-visible:outline-2 focus-visible:outline-cobalt-500"
          />
          <button
            type="button"
            aria-label="Copy invitation link"
            title="Copy invitation link"
            className={`${iconButtonClass} bg-cobalt-600 text-white [@media(hover:hover)]:hover:bg-cobalt-700`}
            onClick={() => void copyLink()}
          >
            <CopyIcon width={18} height={18} strokeWidth={2} />
          </button>
        </section>
        <output className="text-small font-medium" aria-live="polite">
          {feedback}
        </output>
      </VStack>
    </Card>
  );
}

function LoadingMembers() {
  return (
    <VStack gap={0} padding={4} aria-busy="true" aria-label="Loading staff">
      {[0, 1, 2, 3].map((row) => (
        <HStack key={row} gap={3} paddingBlock={2}>
          <Skeleton width={32} height={32} radius="rounded" index={row} />
          <VStack gap={1}>
            <Skeleton width={140} height={12} index={row} />
            <Skeleton width={180} height={10} index={row} />
          </VStack>
        </HStack>
      ))}
    </VStack>
  );
}

function StaffForm({
  member,
  roles,
  branches,
  close,
  onSaved,
}: {
  member?: Member;
  roles: RoleOption[];
  branches: BranchOption[];
  close: () => void;
  onSaved: (message: string) => void;
}) {
  const [fullName, setFullName] = useState(member?.fullName ?? "");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<UserRole>(member?.role ?? "CASHIER");
  const [status, setStatus] = useState<UserStatus>(member?.status ?? "INVITED");
  const [branchSelection, setBranchSelection] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inviteUrl, setInviteUrl] = useState<string | null>(null);

  const defaultBranches = member?.branchAccess?.length
    ? member.branchAccess.map(({ branch }) => branch.id)
    : branches.map(({ id }) => id);
  const branchIds = branchSelection ?? defaultBranches;
  const selectedBranches = branches.filter(({ id }) => branchIds.includes(id)).map(({ id }) => id);
  const needsBranches = !member || branchSelection !== null;
  const disabled =
    busy ||
    !fullName.trim() ||
    (!member && (!email.trim() || !phone.trim())) ||
    (needsBranches && selectedBranches.length === 0);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (disabled) return;
    setBusy(true);
    setError(null);
    try {
      if (member) {
        const updated = await memberApi.update(member.id, {
          fullName: fullName.trim(),
          ...(role !== member.role ? { role } : {}),
          ...(status !== member.status ? { status } : {}),
          ...(branchSelection !== null ? { branchIds: selectedBranches } : {}),
        });
        onSaved(`${updated.fullName}'s details were updated.`);
        close();
      } else {
        const result = await memberApi.invite({
          fullName: fullName.trim(),
          email: email.trim(),
          phone: phone.trim(),
          role,
          branchIds: selectedBranches,
        });
        setInviteUrl(result.inviteUrl);
        onSaved(`${result.member.fullName} was invited.`);
      }
    } catch (caught) {
      setError(
        messageOf(caught, member ? "Could not update staff." : "Could not create the invitation."),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <InternationalizationProvider locale="en" overrides={{ en: { "@astryx.field.required": "" } }}>
      <Panel
        title={inviteUrl ? "Invitation ready" : member ? "Edit staff" : "Invite staff"}
        close={close}
        busy={busy}
      >
        {inviteUrl ? (
          <InvitationLink inviteUrl={inviteUrl} fullName={fullName.trim()} />
        ) : (
          <form onSubmit={submit}>
            <VStack gap={4}>
              {error && <Banner status="error" title={error} />}
              <FormLayout>
                <TextInput
                  label="Full name *"
                  value={fullName}
                  onChange={setFullName}
                  controlClassName={controlClass}
                  isRequired
                />
                {member ? (
                  <Text type="supporting" color="secondary" wordBreak="break-all">
                    {member.email}
                  </Text>
                ) : (
                  <>
                    <TextInput
                      label="Work email *"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={setEmail}
                      controlClassName={controlClass}
                      isRequired
                    />
                    <TextInput
                      label="Phone *"
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel"
                      placeholder="0300 1234567"
                      value={phone}
                      onChange={setPhone}
                      controlClassName={controlClass}
                      isRequired
                    />
                  </>
                )}
                <Selector
                  label="Role"
                  value={role}
                  controlClassName={controlClass}
                  options={roles}
                  onChange={(value) =>
                    setRole(roles.find((option) => option.value === value)?.value ?? role)
                  }
                />
                {member && member.status !== "INVITED" && (
                  <Selector
                    label="Status"
                    value={status}
                    controlClassName={controlClass}
                    options={[
                      { label: "Active", value: "ACTIVE" },
                      { label: "Suspended", value: "SUSPENDED" },
                    ]}
                    onChange={(value) => setStatus(value === "SUSPENDED" ? "SUSPENDED" : "ACTIVE")}
                  />
                )}
                {branches.length > 0 && (
                  <CheckboxList
                    label="Branch access *"
                    value={branchIds}
                    onChange={setBranchSelection}
                    isRequired
                  >
                    {branches.map((branch) => (
                      <CheckboxListItem
                        key={branch.id}
                        label={`${branch.code} · ${branch.name}`}
                        value={branch.id}
                      />
                    ))}
                  </CheckboxList>
                )}
                {!member && branches.length === 0 && (
                  <Text type="supporting" color="secondary">
                    Create an active branch before inviting staff.
                  </Text>
                )}
              </FormLayout>
              <HStack hAlign="end">
                <Button
                  type="submit"
                  label={member ? "Save changes" : "Generate invitation"}
                  variant="primary"
                  className={buttonClass("primary")}
                  isLoading={busy}
                  isDisabled={disabled}
                />
              </HStack>
            </VStack>
          </form>
        )}
      </Panel>
    </InternationalizationProvider>
  );
}

function DeleteMember({
  member,
  close,
  onDeleted,
}: {
  member: Member;
  close: () => void;
  onDeleted: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isInvite = member.status === "INVITED";

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await memberApi.remove(member.id);
      onDeleted(`${member.fullName} was removed.`);
      close();
    } catch (caught) {
      setError(messageOf(caught, "Could not delete staff."));
      setBusy(false);
    }
  }

  return (
    <Panel
      title={isInvite ? "Delete staff invitation?" : "Delete staff account?"}
      close={close}
      busy={busy}
    >
      <VStack gap={3}>
        {error && <Banner status="error" title={error} />}
        <VStack gap={0}>
          <Text weight="semibold" wordBreak="break-word">
            {member.fullName}
          </Text>
          <Text type="supporting" color="secondary" wordBreak="break-all">
            {member.email}
          </Text>
        </VStack>
        <Text as="p">
          {isInvite
            ? "This removes the staff record and invalidates the invitation link."
            : "This removes the staff account and ends its access. Past pharmacy transactions stay in your records."}
        </Text>
        <HStack gap={2} hAlign="end" wrap="wrap">
          <ActionButton variant="mist" disabled={busy} onClick={close}>
            Cancel
          </ActionButton>
          <ActionButton
            variant="ghost"
            className="bg-red-600 text-white hover:bg-red-700"
            leadingIcon={<TrashIcon />}
            disabled={busy}
            onClick={() => void remove()}
          >
            {busy ? "Deleting…" : isInvite ? "Delete invitation" : "Delete staff"}
          </ActionButton>
        </HStack>
      </VStack>
    </Panel>
  );
}
