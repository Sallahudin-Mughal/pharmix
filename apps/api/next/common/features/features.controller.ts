import { ForbiddenException } from "../runtime";
import { AuditService } from "../audit/audit.service";
import { IsBoolean, IsIn } from "class-validator";

import { TenantContext } from "../tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { FEATURE_KEYS, type FeatureKey } from "./feature-catalog";
import { FeaturesService } from "./features.service";

export class ToggleFeatureDto {
  @IsIn(FEATURE_KEYS)
  key!: FeatureKey;

  @IsBoolean()
  enabled!: boolean;
}

/**
 * Read the resolved feature map for the caller's pharmacy. Any signed-in user
 * may read it — the web navigation uses it to hide modules the business does
 * not have.
 */

export class FeaturesController {
  constructor(
    private readonly features: FeaturesService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    private readonly context: TenantContext,
  ) {}

  async list() {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: auth.tenantId },
        select: { businessType: true },
      });

      return {
        available: this.features.available(auth.tenantId, tenant.businessType),
        features: await this.features.read(tx, auth.tenantId, tenant.businessType),
      };
    });
  }

  async toggle(dto: ToggleFeatureDto) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const flag = await tx.featureFlag.upsert({
        where: { tenantId_key: { tenantId: auth.tenantId, key: dto.key } },
        create: { tenantId: auth.tenantId, key: dto.key, enabled: dto.enabled, source: "MANUAL" },
        update: { enabled: dto.enabled, source: "MANUAL" },
        select: { key: true, enabled: true, source: true },
      });

      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: auth.tenantId },
        select: { businessType: true },
      });

      if (!this.features.available(auth.tenantId, tenant.businessType)[dto.key]) {
        throw new ForbiddenException("Module unavailable for this business type or plan");
      }
      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "FEATURE_UPDATED",
        entityType: "feature_flag",
        after: flag,
      });
      return { flag, features: await this.features.read(tx, auth.tenantId, tenant.businessType) };
    });
  }
}
