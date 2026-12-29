export type Supplier = {
  id: string;
  name: string;
  contact: string;
  ntn: string;
  strn: string;
  termsDays: number;
};
export type Line = {
  medicineId: string;
  label: string;
  packs: number;
  packSize: number;
  packCostPaisa: number;
  medicine?: { unit: string; units: { name: string; factor: number }[] };
};
export type Order = {
  id: string;
  supplierId: string;
  number: string;
  status: string;
  createdAt: string;
  fiscalYear: string;
  purchaseOrderItemRows: Line[];
};
export type Receipt = Omit<Order, "purchaseOrderItemRows"> & {
  supplier?: { name: string };
  orderId?: string | null;
  totalPaisa: number;
  paidPaisa: number;
  returnedPaisa: number;
};
export type Batch = {
  id: string;
  medicineId: string;
  batchNo: string;
  expiry: string;
  quantity: number;
  packCostPaisa: number;
  packSize: number;
  mrpPaisa: number;
  tpPaisa: number;
  item: { grnId: string; bonus: number; packs: number };
  medicine: {
    brand: string;
    strength: string;
    unit: string;
    manufacturer?: { id: string; name: string };
    units?: { name: string; factor: number }[];
  };
};
export type Snapshot = {
  suppliers: Supplier[];
  orders: Order[];
  receipts: Receipt[];
  batches: Batch[];
  ledger: {
    id: string;
    partyId: string;
    documentId: string;
    type: string;
    createdAt: string;
    creditPaisa: number;
    debitPaisa: number;
  }[];
  payments: {
    id: string;
    partyId: string;
    method: string;
    amountPaisa: number;
    chequeDate?: string | null;
    chequeEncashDate?: string | null;
    chequeClearedAt?: string | null;
    paymentAllocationRows: { documentId: string; amountPaisa: number }[];
  }[];
};
export const day = (v: string) => v.slice(0, 10);
export const due = (r: Receipt) =>
  r.status === "VOID" ? 0 : Math.max(0, r.totalPaisa - r.paidPaisa - r.returnedPaisa);
