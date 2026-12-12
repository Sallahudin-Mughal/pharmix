import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { BusinessType, Prisma } from "@prisma/client";

import type { Env } from "../config/env";
import { defaultFeatureFlags, FEATURE_KEYS, type FeatureKey } from "./feature-catalog";

export type FeatureMap = Record<FeatureKey, boolean>;

/**
 * Reads the tenant's feature flags, always merged with the business-type
 * defaults so a missing row can never hide a module the tenant paid for.
 */
@Injectable()
export class FeaturesService {
  constructor(private readonly config: ConfigService) {}

  available(id: string, businessType: BusinessType): FeatureMap {
    const plan = this.config.getOrThrow<Env["TENANT_PLANS"]>("TENANT_PLANS")[id];
    const flags = defaultFeatureFlags(businessType);
    if (plan === "RETAIL_BASIC" || plan === "RETAIL_PRO") flags["wholesale.invoicing"] = false;
    if (plan === "WHOLESALE") flags["retail.pos"] = false;
    if (plan === "WHOLESALE" || plan === "RETAIL_BASIC") flags.prescriptions = false;
    return flags;
  }

  async read(
    tx: Prisma.TransactionClient,
    tenantId: string,
    businessType: BusinessType,
  ): Promise<FeatureMap> {
    const rows = await tx.featureFlag.findMany({
      where: { tenantId, source: "MANUAL", enabled: false },
      select: { key: true },
    });
    const flags = this.available(tenantId, businessType);

    for (const row of rows) {
      if ((FEATURE_KEYS as readonly string[]).includes(row.key)) {
        flags[row.key as FeatureKey] = false;
      }
    }

    return flags;
  }

  /** Creates/updates the business-type defaults for a tenant (inside a tx). */
  async sync(
    tx: Prisma.TransactionClient,
    tenantId: string,
    businessType: BusinessType,
  ): Promise<void> {
    const defaults = defaultFeatureFlags(businessType);

    for (const key of FEATURE_KEYS) {
      await tx.featureFlag.upsert({
        where: { tenantId_key: { tenantId, key } },
        create: { tenantId, key, enabled: defaults[key], source: "BUSINESS_TYPE" },
        update: { enabled: defaults[key] },
      });
    }
  }
}
