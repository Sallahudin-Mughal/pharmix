export type CustomerType = "RETAIL" | "PHARMACY" | "CLINIC" | "HOSPITAL" | "DISTRIBUTOR";
export type FilerStatus = "UNREGISTERED" | "FILER" | "NON_FILER";
export type LicenseState = "NONE" | "VALID" | "EXPIRING" | "EXPIRED";
export type CustomerFilter =
  "all" | "blocked" | "over_limit" | "overdue" | "license_expiring" | "license_expired";

export type CustomerTypeInfo = { code: CustomerType; label: string };

export type Customer = {
  id: string;
  name: string;
  phone: string;
  ntn: string;
  strn: string;
  filerStatus: FilerStatus;
  customerType: CustomerType;
  licenseNo: string | null;
  licenseExpiry: string | null;
  creditLimitPaisa: number | null;
  creditDays: number | null;
  blocked: boolean;
  createdAt: string;
};

export type CustomerRow = Customer & {
  outstandingPaisa: number;
  overduePaisa: number;
  oldestOverdueDays: number;
  openInvoiceCount: number;
  license: { state: LicenseState; daysLeft: number | null };
  saleCount: number;
  lastSaleAt: string | null;
};

export type CustomerSummary = {
  total: number;
  blocked: number;
  overLimit: number;
  overdue: number;
  licenseExpiring: number;
  licenseExpired: number;
  outstandingPaisa: number;
  overduePaisa: number;
};

export type CustomerList = {
  page: number;
  pageSize: number;
  total: number;
  customers: CustomerRow[];
  types: CustomerTypeInfo[];
  summary: CustomerSummary;
};

export type Credit = {
  customerId: string;
  customerName: string;
  customerType: CustomerType;
  blocked: boolean;
  creditLimitPaisa: number | null;
  creditDays: number | null;
  outstandingPaisa: number;
  overduePaisa: number;
  oldestOverdueDays: number;
  openInvoiceCount: number;
  utilizationBps: number | null;
  availablePaisa: number | null;
  license: {
    no: string | null;
    expiry: string | null;
    state: LicenseState;
    daysLeft: number | null;
  };
  reasons: string[];
  warnings: string[];
};

export type Invoice = {
  id: string;
  number: string;
  createdAt: string;
  totalPaisa: number;
  returnedPaisa: number;
  paidPaisa: number | null;
  duePaisa: number;
  days: number;
  status: string;
  source: "SALE" | "OPENING";
};

export type LedgerEntry = {
  id: string;
  type: string;
  documentId: string;
  createdAt: string;
  debitPaisa: number;
  creditPaisa: number;
  reference: string | null;
};

export type Payment = {
  id: string;
  method: string;
  amountPaisa: number;
  createdAt: string;
  requestId: string | null;
  paymentAllocationRows: { documentId: string; amountPaisa: number }[];
};

export type CustomerSale = {
  id: string;
  number: string;
  fiscalYear: string;
  createdAt: string;
  totalPaisa: number;
  returnedPaisa: number;
  paidPaisa: number | null;
  duePaisa: number;
  status: string;
  saleType: string;
  buyerType: string;
};

export type CustomerDetail = {
  customer: Customer;
  credit: Credit;
  aging: Record<"0-30" | "31-60" | "61-90" | "90+", number>;
  invoices: Invoice[];
  entries: LedgerEntry[];
  payments: Payment[];
  sales: CustomerSale[];
};

export type AgingRow = {
  id: string;
  name: string;
  phone: string;
  customerType: CustomerType;
  creditDays: number | null;
  buckets: Record<"0-30" | "31-60" | "61-90" | "90+", number>;
  totalPaisa: number;
  openInvoiceCount: number;
};

export type AgingReport = {
  customers: AgingRow[];
  totals: Record<"0-30" | "31-60" | "61-90" | "90+", number>;
  generatedAt: string;
};

export type ReminderRow = {
  id: string;
  name: string;
  phone: string;
  customerType: CustomerType;
  licenseNo: string | null;
  licenseExpiry: string | null;
  blocked: boolean;
  license: { state: LicenseState; daysLeft: number | null };
  outstandingPaisa: number;
};

export type Reminders = { days: number; expired: ReminderRow[]; expiring: ReminderRow[] };

export type StatementLine = {
  id: string;
  date: string;
  type: string;
  reference: string | null;
  debitPaisa: number;
  creditPaisa: number;
  balancePaisa: number;
};

export type Statement = {
  customer: Customer;
  from: string | null;
  to: string | null;
  openingPaisa: number;
  closingPaisa: number;
  rows: StatementLine[];
};

export type ImportResult = {
  created: number;
  skipped: number;
  errors: { row: number; message: string }[];
};

export type SaveValues = {
  name: string;
  customerType: CustomerType;
  phone: string;
  ntn: string;
  strn: string;
  filerStatus: FilerStatus;
  licenseNo: string;
  licenseExpiry: string;
  creditLimit: string;
  creditDays: string;
};

export const TYPE_LABEL: Record<CustomerType, string> = {
  RETAIL: "Retail",
  PHARMACY: "Pharmacy",
  CLINIC: "Clinic",
  HOSPITAL: "Hospital",
  DISTRIBUTOR: "Distributor",
};

export const FILER_LABEL: Record<FilerStatus, string> = {
  UNREGISTERED: "Unregistered",
  FILER: "Filer",
  NON_FILER: "Non-filer",
};

export const day = (value: string) => value.slice(0, 10);

export function dateTime(iso: string) {
  return new Date(iso).toLocaleString("en-PK", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  });
}
