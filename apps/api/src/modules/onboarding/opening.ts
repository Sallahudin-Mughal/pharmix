import type { Prisma } from "@prisma/client";

export async function openingDue(
  tx: Prisma.TransactionClient,
  branchId: string,
  partyType: "CUSTOMER" | "SUPPLIER",
  partyId: string,
) {
  const row = await tx.ledgerEntry.findFirst({
    where: { branchId, partyId, partyType, type: "OPENING" },
  });
  if (!row) return null;
  const paid = await tx.paymentAllocation.aggregate({
    where: { documentId: row.documentId },
    _sum: { amountPaisa: true },
  });
  const duePaisa = row.debitPaisa + row.creditPaisa - (paid._sum.amountPaisa ?? 0n);
  return duePaisa > 0n
    ? {
        id: row.documentId,
        number: "Opening balance",
        duePaisa,
        days: Math.floor((Date.now() - row.createdAt.getTime()) / 86400000),
      }
    : null;
}
