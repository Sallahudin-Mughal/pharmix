import { request } from "@/lib/api";
import type {
  AgingReport,
  CustomerDetail,
  CustomerFilter,
  CustomerList,
  CustomerType,
  ImportResult,
  Reminders,
  SaveValues,
  Statement,
} from "./types";

const base = (branchId: string) => "/customers/" + branchId;

function queryString(params: Record<string, string | undefined>) {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) search.set(key, value);
  }
  const text = search.toString();
  return text ? "?" + text : "";
}

export const customerApi = {
  list(
    branchId: string,
    filters: {
      q: string;
      type?: CustomerType;
      filter: CustomerFilter;
      page: number;
      pageSize: number;
    },
  ) {
    return request<CustomerList>(
      base(branchId) +
        queryString({ ...filters, page: String(filters.page), pageSize: String(filters.pageSize) }),
    );
  },

  detail(branchId: string, customerId: string) {
    return request<CustomerDetail>(base(branchId) + "/" + customerId);
  },

  aging(branchId: string) {
    return request<AgingReport>(base(branchId) + "/aging");
  },

  reminders(branchId: string, days: number) {
    return request<Reminders>(base(branchId) + "/reminders?days=" + days);
  },

  statement(branchId: string, customerId: string, range: { from?: string; to?: string }) {
    return request<Statement>(
      base(branchId) +
        "/" +
        customerId +
        "/statement" +
        queryString({ from: range.from, to: range.to }),
    );
  },

  save(branchId: string, values: SaveValues, customerId?: string) {
    return request<{ id: string }>(base(branchId), {
      body: { action: "save", id: customerId, ...values },
    });
  },

  block(branchId: string, customerId: string) {
    return request<{ id: string; blocked: boolean }>(base(branchId), {
      body: { action: "block", customerId },
    });
  },

  unblock(branchId: string, customerId: string) {
    return request<{ id: string; blocked: boolean }>(base(branchId), {
      body: { action: "unblock", customerId },
    });
  },

  pay(
    branchId: string,
    input: {
      requestId: string;
      customerId: string;
      saleId?: string;
      method: string;
      amount: string;
    },
  ) {
    return request<{ id: string }>(base(branchId), { body: { action: "pay", ...input } });
  },

  importRows(branchId: string, rows: Record<string, string>[]) {
    return request<ImportResult>(base(branchId), { body: { action: "import", rows } });
  },
};
