import { BusinessType } from "@prisma/client";

/** Business-type defaults are restricted by plan and manual switches in FeaturesService. */
export const FEATURE_KEYS = [
  "retail.pos",
  "wholesale.invoicing",
  "prescriptions",
  "reports.basic",
] as const;

export type FeatureKey = (typeof FEATURE_KEYS)[number];

const ENABLED_FOR: Record<FeatureKey, BusinessType[]> = {
  "retail.pos": [BusinessType.RETAIL, BusinessType.BOTH],
  "wholesale.invoicing": [BusinessType.WHOLESALE, BusinessType.BOTH],
  prescriptions: [BusinessType.RETAIL, BusinessType.BOTH],
  "reports.basic": [BusinessType.RETAIL, BusinessType.WHOLESALE, BusinessType.BOTH],
};

export function defaultFeatureFlags(businessType: BusinessType): Record<FeatureKey, boolean> {
  return FEATURE_KEYS.reduce(
    (flags, key) => {
      flags[key] = ENABLED_FOR[key].includes(businessType);
      return flags;
    },
    {} as Record<FeatureKey, boolean>,
  );
}
