import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";

import { AuditService } from "../../common/audit/audit.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import type { UpdateTenantSettingsDto } from "./dto/update-tenant-settings.dto";

export const tenantDetailSelect = {
  id: true,
  name: true,
  slug: true,
  businessType: true,
  fbrIntegrationRequired: true,
  defaultWarrantyTerms: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.TenantSelect;

@Injectable()
export class TenantService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: TenantContext,
    private readonly audit: AuditService,
  ) {}

  async get() {
    // Deliberately uses the tenant-scoped extension client (not withTenant) so
    // every ordinary read exercises the same RLS path as future modules.
    return this.prisma.db.tenant.findUniqueOrThrow({
      where: { id: this.context.requireTenantId() },
      select: tenantDetailSelect,
    });
  }

  async updateSettings(dto: UpdateTenantSettingsDto, ip?: string) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const before = await tx.tenant.findUniqueOrThrow({
        where: { id: auth.tenantId },
        select: tenantDetailSelect,
      });

      const after = await tx.tenant.update({
        where: { id: auth.tenantId },
        data: {
          ...(dto.fbrIntegrationRequired !== undefined
            ? { fbrIntegrationRequired: dto.fbrIntegrationRequired }
            : {}),
          defaultWarrantyTerms: dto.defaultWarrantyTerms?.trim(),
        },
        select: tenantDetailSelect,
      });

      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "TENANT_SETTINGS_UPDATED",
        entityType: "tenant",
        entityId: auth.tenantId,
        before: {
          businessType: before.businessType,
          fbrIntegrationRequired: before.fbrIntegrationRequired,
          defaultWarrantyTerms: before.defaultWarrantyTerms,
        },
        after: {
          businessType: after.businessType,
          fbrIntegrationRequired: after.fbrIntegrationRequired,
          defaultWarrantyTerms: after.defaultWarrantyTerms,
        },
        ip,
      });

      return after;
    });
  }
}
