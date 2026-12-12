import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, UserRole, type DocumentType } from "@prisma/client";

import { AuditService } from "../../common/audit/audit.service";
import { FeaturesService } from "../../common/features/features.service";
import { TenantContext, type AuthContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import type { AllocateDocumentNumberDto, UpdateSequenceDto } from "./dto/document.dto";
import { fiscalYearFor, formatDocumentNumber } from "./fiscal-year";

/** Short code inserted in the default prefix, e.g. `MAIN-SALE-000001`. */
const DOC_TYPE_CODE: Record<DocumentType, string> = {
  SALE: "SALE",
  WSALE: "WSALE",
  PO: "PO",
  GRN: "GRN",
  CREDIT_NOTE: "CN",
  CHALLAN: "CH",
  RECEIPT: "RCPT",
  TRANSFER: "TRF",
};

const SEE_ALL_BRANCHES: UserRole[] = [UserRole.OWNER, UserRole.MANAGER, UserRole.SUPER_ADMIN];

export interface AllocateInput {
  branchId: string;
  docType: DocumentType;
  prefix?: string;
  padding?: number;
  /** Defaults to now; tests can pin the date to check fiscal-year rollover. */
  date?: Date;
}

export interface AllocatedNumber {
  branchId: string;
  docType: DocumentType;
  fiscalYear: string;
  prefix: string;
  number: string;
  sequenceNo: number;
}

/**
 * D5: document numbers are allocated in the caller's transaction with a single
 * atomic statement, so 100 parallel requests can never share a number.
 *
 * The statement inserts the sequence row on first use and, on every later call,
 * locks the row and increments it:
 *
 *   INSERT … ON CONFLICT DO UPDATE SET next_no = next_no + 1 RETURNING next_no
 *
 * Concurrent callers block on the row lock until the winner commits, then
 * increment the committed value — no read-then-write race.
 */
@Injectable()
export class DocumentSequenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: TenantContext,
    private readonly audit: AuditService,
    private readonly features: FeaturesService,
  ) {}

  async list() {
    const auth = this.context.require();
    const restricted = !SEE_ALL_BRANCHES.includes(auth.role);

    return this.prisma.db.documentSequence.findMany({
      where: restricted ? { branch: { userAccess: { some: { userId: auth.userId } } } } : undefined,
      orderBy: [{ fiscalYear: "desc" }, { docType: "asc" }, { branch: { code: "asc" } }],
      select: {
        id: true,
        branchId: true,
        docType: true,
        fiscalYear: true,
        prefix: true,
        nextNo: true,
        padding: true,
        updatedAt: true,
        branch: { select: { code: true, name: true } },
      },
    });
  }

  /** Allocates a number on its own; document modules call `allocate()` inside their own tx. */
  async allocateOne(dto: AllocateDocumentNumberDto): Promise<AllocatedNumber> {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      return this.allocate(tx, auth.tenantId, auth, {
        branchId: dto.branchId,
        docType: dto.docType,
        prefix: dto.prefix,
        padding: dto.padding,
      });
    });
  }

  async allocate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    auth: Pick<AuthContext, "userId" | "role">,
    input: AllocateInput,
  ): Promise<AllocatedNumber> {
    const branch = await this.assertBranchAccess(tx, auth as AuthContext, input.branchId);
    if (input.docType === "SALE" || input.docType === "WSALE") {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: { businessType: true },
      });
      const flags = await this.features.read(tx, tenantId, tenant.businessType);
      if (!flags[input.docType === "SALE" ? "retail.pos" : "wholesale.invoicing"]) {
        throw new ForbiddenException("This invoice module is disabled");
      }
    }
    const fiscalYear = fiscalYearFor(input.date ?? new Date());
    const prefix = normalizePrefix(
      input.prefix ?? `${branch.code}-${DOC_TYPE_CODE[input.docType]}`,
    );
    const padding = input.padding ?? 6;

    const rows = await tx.$queryRaw<Array<{ next_no: number; prefix: string; padding: number }>>(
      Prisma.sql`
        INSERT INTO "document_sequences"
          ("id", "tenant_id", "branch_id", "doc_type", "fiscal_year", "prefix", "next_no", "padding", "created_at", "updated_at")
        VALUES
          (gen_random_uuid(), ${tenantId}::uuid, ${input.branchId}::uuid, ${input.docType}::"DocumentType", ${fiscalYear}, ${prefix}, 1, ${padding}, now(), now())
        ON CONFLICT ("tenant_id", "branch_id", "doc_type", "fiscal_year")
        DO UPDATE SET
          "next_no" = "document_sequences"."next_no" + 1,
          "updated_at" = now()
        RETURNING "next_no", "prefix", "padding"
      `,
    );

    const row = rows[0];
    if (!row) {
      throw new BadRequestException("Could not allocate a document number");
    }

    return {
      branchId: input.branchId,
      docType: input.docType,
      fiscalYear,
      prefix: row.prefix,
      sequenceNo: row.next_no,
      number: formatDocumentNumber(row.prefix, row.next_no, row.padding),
    };
  }

  async configure(id: string, dto: UpdateSequenceDto, ip?: string) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM document_sequences WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await tx.documentSequence.findUnique({ where: { id } });
      if (!before) throw new NotFoundException("Sequence not found");

      if (dto.nextNo !== undefined && dto.nextNo < before.nextNo) {
        throw new BadRequestException(
          "A sequence can only move forward — document numbers may not be reused",
        );
      }

      const after = await tx.documentSequence.update({
        where: { id },
        data: {
          ...(dto.prefix !== undefined ? { prefix: normalizePrefix(dto.prefix) } : {}),
          ...(dto.padding !== undefined ? { padding: dto.padding } : {}),
          ...(dto.nextNo !== undefined ? { nextNo: dto.nextNo } : {}),
        },
        select: {
          id: true,
          branchId: true,
          docType: true,
          fiscalYear: true,
          prefix: true,
          nextNo: true,
          padding: true,
          updatedAt: true,
        },
      });

      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "DOCUMENT_SEQUENCE_UPDATED",
        entityType: "document_sequence",
        entityId: id,
        before: { prefix: before.prefix, nextNo: before.nextNo, padding: before.padding },
        after: { prefix: after.prefix, nextNo: after.nextNo, padding: after.padding },
        ip,
      });

      return after;
    });
  }

  private async assertBranchAccess(
    tx: Prisma.TransactionClient,
    auth: AuthContext,
    branchId: string,
  ): Promise<{ id: string; code: string; name: string }> {
    const branch = await tx.branch.findFirst({
      where: { id: branchId, isActive: true },
      select: { id: true, code: true, name: true },
    });
    if (!branch) throw new BadRequestException("Branch not found or inactive");

    if (!SEE_ALL_BRANCHES.includes(auth.role)) {
      const access = await tx.userBranchAccess.findUnique({
        where: { userId_branchId: { userId: auth.userId, branchId } },
        select: { id: true },
      });
      if (!access) throw new ForbiddenException("You do not have access to that branch");
    }

    return branch;
  }
}

function normalizePrefix(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, "")
    .slice(0, 40);
}
