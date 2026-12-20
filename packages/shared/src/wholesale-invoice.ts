export type WholesaleInvoiceDetails = {
  customerAddress: string;
  sellerLicence: string;
  remarks: string;
  warrantyTerms: string;
};

export type WholesaleInvoiceDocument = {
  number: string | null;
  issuedAt: string;
  seller: { name: string; address: string | null; phone: string | null };
  customerName: string;
  issuedBy: string;
  details: WholesaleInvoiceDetails;
  itemCount: number;
  totalPaisa: number;
  previousBalancePaisa: number | null;
  paidAtIssuePaisa: number | null;
  lines: {
    label: string;
    unit: string;
    factor: number;
    paidUnits: number;
    bonusUnits: number;
    batchNo: string;
    packRatePaisa: number;
    discountPaisa: number;
    totalPaisa: number;
    warranty: boolean;
  }[];
};
