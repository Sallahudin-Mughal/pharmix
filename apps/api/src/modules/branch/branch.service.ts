import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { Prisma, UserRole } from "@prisma/client";

import { AuditService } from "../../common/audit/audit.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { normalizeBranchCode } from "./branch-code";
import type { CreateBranchDto, UpdateBranchDto } from "./dto/branch.dto";

export const branchSelect = {
  id: true,
  name: true,
  code: true,
  address: true,
  phone: true,
  isActive: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.BranchSelect;

const SEE_ALL_ROLES: UserRole[] = [UserRole.OWNER, UserRole.MANAGER, UserRole.SUPER_ADMIN];

@Injectable()
export class BranchService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: TenantContext,
    private readonly audit: AuditService,
  ) {}

  /**
   * Owners and managers see every branch; other roles only the branches they
   * are assigned to. RLS already limits this to the current tenant.
   */
  async list() {
    const auth = this.context.require();
    const restricted = !SEE_ALL_ROLES.includes(auth.role);

    return this.prisma.db.branch.findMany({
      where: restricted ? { userAccess: { some: { userId: auth.userId } } } : {},
      orderBy: [{ isActive: "desc" }, { code: "asc" }],
      select: branchSelect,
    });
  }

  async create(dto: CreateBranchDto, ip?: string) {
    const auth = this.context.require();
    const tenantId = auth.tenantId;
    const code = normalizeBranchCode(dto.code);

    return this.prisma.withTenant(tenantId, async (tx) => {
      const existing = await tx.branch.findUnique({
        where: { tenantId_code: { tenantId, code } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException("That branch code is already in use");
      }

      const branch = await tx.branch.create({
        data: {
          tenantId,
          code,
          name: dto.name.trim(),
          address: dto.address?.trim() || null,
          phone: dto.phone?.trim() || null,
        },
        select: branchSelect,
      });

      // Keep the creator's own branch list complete.
      await tx.userBranchAccess.create({
        data: { tenantId, userId: auth.userId, branchId: branch.id },
      });

      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: "BRANCH_CREATED",
        entityType: "branch",
        entityId: branch.id,
        after: { name: branch.name, code: branch.code },
        ip,
      });

      return branch;
    });
  }

  async update(id: string, dto: UpdateBranchDto, ip?: string) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      if (dto.isActive === false) {
        await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${auth.tenantId}::uuid FOR UPDATE`;
      }
      const before = await tx.branch.findUnique({ where: { id }, select: branchSelect });
      if (!before) throw new NotFoundException("Branch not found");

      if (dto.code) {
        const code = normalizeBranchCode(dto.code);
        const clash = await tx.branch.findFirst({
          where: { code, NOT: { id } },
          select: { id: true },
        });
        if (clash) throw new ConflictException("That branch code is already in use");
      }

      if (dto.isActive === false && before.isActive) {
        const active = await tx.branch.count({ where: { isActive: true } });
        if (active <= 1) {
          throw new BadRequestException("A pharmacy needs at least one active branch");
        }
      }

      const after = await tx.branch.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.code !== undefined ? { code: normalizeBranchCode(dto.code) } : {}),
          ...(dto.address !== undefined ? { address: dto.address.trim() || null } : {}),
          ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
          ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
        },
        select: branchSelect,
      });

      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "BRANCH_UPDATED",
        entityType: "branch",
        entityId: id,
        before: { name: before.name, code: before.code, isActive: before.isActive },
        after: { name: after.name, code: after.code, isActive: after.isActive },
        ip,
      });

      return after;
    });
  }

  /** Deactivates rather than deletes, so old documents keep their branch. */
  async deactivate(id: string, ip?: string) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${auth.tenantId}::uuid FOR UPDATE`;
      const branch = await tx.branch.findUnique({ where: { id }, select: branchSelect });
      if (!branch) throw new NotFoundException("Branch not found");
      if (!branch.isActive) return branch;

      const active = await tx.branch.count({ where: { isActive: true } });
      if (active <= 1) {
        throw new BadRequestException("A pharmacy needs at least one active branch");
      }

      const after = await tx.branch.update({
        where: { id },
        data: { isActive: false },
        select: branchSelect,
      });

      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "BRANCH_DEACTIVATED",
        entityType: "branch",
        entityId: id,
        after: { code: after.code },
        ip,
      });

      return after;
    });
  }
}
