import { ForbiddenException, NotFoundException } from "../../common/runtime";
import type { Prisma } from "@prisma/client";
import { formatPKR, roundHalfUpDivide, sumPaisa } from "@pharmix/shared";

import { today } from "../inventory/stock";
import { openingDue } from "../onboarding/opening";

type Tx = Prisma.TransactionClient;
export type Scope = { tenantId: string; branchId: string };
export type LicenseState = "NONE" | "VALID" | "EXPIRING" | "EXPIRED";

const dayMs = 86_400_000;
/** A licence that expires inside this window is shown as a warning. */
export const LICENSE_WARNING_DAYS = 30;

export interface CreditSnapshot {
  customerId: string;
  customerName: string;
  customerType: string;
  blocked: boolean;
  creditLimitPaisa: bigint | null;
  creditDays: number | null;
  outstandingPaisa: bigint;
  overduePaisa: bigint;
  oldestOverdueDays: number;
  openInvoiceCount: number;
  utilizationBps: number | null;
  availablePaisa: bigint | null;
  license: {
    no: string | null;
    expiry: string | null;
    state: LicenseState;
    daysLeft: number | null;
  };
  reasons: string[];
  warnings: string[];
}

export interface OpenInvoice {
  id: string;
  number: string;
  createdAt: Date;
  totalPaisa: bigint;
  returnedPaisa: bigint;
  paidPaisa: bigint | null;
  duePaisa: bigint;
  days: number;
  status: string;
  source: "SALE" | "OPENING";
}

export function daysBetween(from: Date, now = Date.now()) {
  return Math.max(0, Math.floor((now - from.getTime()) / dayMs));
}

function isoDate(value: Date) {
  return value.toISOString().slice(0, 10);
}

export function licenseState(expiry: Date | null, now = new Date()) {
  if (!expiry) return { state: "NONE" as LicenseState, daysLeft: null };
  const daysLeft = Math.round((Date.parse(isoDate(expiry)) - Date.parse(today(now))) / dayMs);
  if (daysLeft < 0) return { state: "EXPIRED" as LicenseState, daysLeft };
  if (daysLeft <= LICENSE_WARNING_DAYS) return { state: "EXPIRING" as LicenseState, daysLeft };
  return { state: "VALID" as LicenseState, daysLeft };
}

export function saleDue(sale: {
  totalPaisa: bigint;
  returnedPaisa: bigint;
  paidPaisa: bigint | null;
}) {
  return sale.totalPaisa - sale.returnedPaisa - (sale.paidPaisa ?? sale.totalPaisa);
}

/** Open sales plus the opening balance, oldest first. */
export async function openInvoices(
  tx: Tx,
  scope: Scope,
  customerId: string,
  now = Date.now(),
): Promise<OpenInvoice[]> {
  const sales = await tx.sale.findMany({
    where: { branchId: scope.branchId, customerId, status: { notIn: ["PAID", "VOID"] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      number: true,
      createdAt: true,
      totalPaisa: true,
      returnedPaisa: true,
      paidPaisa: true,
      status: true,
    },
  });
  const invoices: OpenInvoice[] = [];
  const opening = await openingDue(tx, scope.branchId, "CUSTOMER", customerId);
  if (opening) {
    invoices.push({
      id: opening.id,
      number: "Opening balance",
      createdAt: new Date(now - opening.days * dayMs),
      totalPaisa: opening.duePaisa,
      returnedPaisa: 0n,
      paidPaisa: 0n,
      duePaisa: opening.duePaisa,
      days: opening.days,
      status: "UNPAID",
      source: "OPENING",
    });
  }
  for (const sale of sales) {
    const duePaisa = saleDue(sale);
    if (duePaisa <= 0n) continue;
    invoices.push({
      ...sale,
      duePaisa,
      days: daysBetween(sale.createdAt, now),
      source: "SALE",
    });
  }
  return invoices.sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  );
}

export async function ledgerBalance(tx: Tx, scope: Scope, customerId: string) {
  const sums = await tx.ledgerEntry.aggregate({
    where: {
      tenantId: scope.tenantId,
      branchId: scope.branchId,
      partyType: "CUSTOMER",
      partyId: customerId,
    },
    _sum: { debitPaisa: true, creditPaisa: true },
  });
  return (sums._sum.debitPaisa ?? 0n) - (sums._sum.creditPaisa ?? 0n);
}

export async function creditSnapshot(
  tx: Tx,
  scope: Scope,
  customerId: string,
  now = Date.now(),
): Promise<CreditSnapshot> {
  const customer = await tx.customer.findFirst({ where: { id: customerId } });
  if (!customer) throw new NotFoundException("Customer unavailable");
  const invoices = await openInvoices(tx, scope, customerId, now);
  const outstandingPaisa = await ledgerBalance(tx, scope, customerId);
  const overdue = invoices.filter(
    (invoice) => customer.creditDays !== null && invoice.days > customer.creditDays,
  );
  const overduePaisa = sumPaisa(overdue.map((invoice) => invoice.duePaisa));
  const oldestOverdueDays = overdue.reduce((days, invoice) => Math.max(days, invoice.days), 0);
  const licence = licenseState(customer.licenseExpiry, new Date(now));
  const utilizationBps =
    customer.creditLimitPaisa === null
      ? null
      : customer.creditLimitPaisa === 0n
        ? outstandingPaisa > 0n
          ? 10_000
          : 0
        : Math.min(
            65_535,
            Number(roundHalfUpDivide(outstandingPaisa * 10_000n, customer.creditLimitPaisa)),
          );
  const availablePaisa =
    customer.creditLimitPaisa === null
      ? null
      : customer.creditLimitPaisa > outstandingPaisa
        ? customer.creditLimitPaisa - outstandingPaisa
        : 0n;

  const reasons: string[] = [];
  const warnings: string[] = [];
  if (customer.blocked) reasons.push("Account is blocked");
  if (licence.state === "EXPIRED")
    reasons.push("Drug licence expired on " + customer.licenseExpiry!.toISOString().slice(0, 10));
  if (customer.creditLimitPaisa !== null && outstandingPaisa > customer.creditLimitPaisa)
    reasons.push(
      "Outstanding " +
        formatPKR(outstandingPaisa) +
        " is above the credit limit " +
        formatPKR(customer.creditLimitPaisa),
    );
  if (overduePaisa > 0n)
    reasons.push(
      formatPKR(overduePaisa) +
        " overdue by up to " +
        oldestOverdueDays +
        " days (terms " +
        customer.creditDays +
        " days)",
    );
  if (licence.state === "EXPIRING")
    warnings.push(
      "Drug licence expires " +
        (licence.daysLeft === 0 ? "today" : "in " + licence.daysLeft + " days"),
    );
  if (
    customer.creditLimitPaisa !== null &&
    utilizationBps !== null &&
    utilizationBps >= 8_000 &&
    outstandingPaisa <= customer.creditLimitPaisa
  )
    warnings.push("Credit utilisation is above 80%");
  if (!customer.licenseNo && customer.customerType !== "RETAIL")
    warnings.push("Drug licence number is not recorded");

  return {
    customerId,
    customerName: customer.name,
    customerType: customer.customerType,
    blocked: customer.blocked,
    creditLimitPaisa: customer.creditLimitPaisa,
    creditDays: customer.creditDays,
    outstandingPaisa,
    overduePaisa,
    oldestOverdueDays,
    openInvoiceCount: invoices.length,
    utilizationBps,
    availablePaisa,
    license: {
      no: customer.licenseNo,
      expiry: customer.licenseExpiry ? isoDate(customer.licenseExpiry) : null,
      ...licence,
    },
    reasons,
    warnings,
  };
}

/**
 * Enforces blocked accounts, expired licences, credit limits and overdue
 * invoices for a credit sale. Only `credit.override` holders may bypass the
 * credit reasons, and the caller must explicitly pass `override`.
 */
export async function assertCredit(
  tx: Tx,
  scope: Scope,
  customerId: string,
  creditPaisa: bigint,
  options: { override: boolean; canOverride: boolean },
  now = Date.now(),
) {
  const snapshot = await creditSnapshot(tx, scope, customerId, now);
  if (snapshot.blocked)
    throw new ForbiddenException("Customer is blocked. Unblock the account before billing.");

  const overrideReasons: string[] = [];
  if (snapshot.license.state === "EXPIRED") overrideReasons.push("Drug licence expired.");
  if (
    creditPaisa > 0n &&
    snapshot.creditLimitPaisa !== null &&
    snapshot.outstandingPaisa + creditPaisa > snapshot.creditLimitPaisa
  ) {
    const projected = snapshot.outstandingPaisa + creditPaisa;
    overrideReasons.push(
      "Credit limit exceeded: " +
        formatPKR(projected) +
        " will be outstanding against a limit of " +
        formatPKR(snapshot.creditLimitPaisa) +
        ".",
    );
  }
  if (creditPaisa > 0n && snapshot.overduePaisa > 0n)
    overrideReasons.push(
      formatPKR(snapshot.overduePaisa) +
        " is overdue by up to " +
        snapshot.oldestOverdueDays +
        " days.",
    );

  if (overrideReasons.length && !(options.override && options.canOverride)) {
    const message =
      overrideReasons.join(" ") +
      (options.canOverride
        ? " Tick the authorised override to continue."
        : " Ask a manager to approve this sale.");
    throw new ForbiddenException(message);
  }

  return {
    snapshot,
    overridden: overrideReasons.length > 0,
    overrideReasons,
  };
}

export function agingBuckets(invoices: { days: number; duePaisa: bigint }[]) {
  const buckets = { "0-30": 0n, "31-60": 0n, "61-90": 0n, "90+": 0n };
  for (const invoice of invoices) {
    const key =
      invoice.days <= 30
        ? "0-30"
        : invoice.days <= 60
          ? "31-60"
          : invoice.days <= 90
            ? "61-90"
            : "90+";
    buckets[key] += invoice.duePaisa;
  }
  return buckets;
}
