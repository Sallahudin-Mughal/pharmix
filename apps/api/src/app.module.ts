import { Module } from "@nestjs/common";
import { OnboardingModule } from "./modules/onboarding/onboarding.module";
import { ConfigModule } from "@nestjs/config";

import { AuditModule } from "./common/audit/audit.module";
import { FeaturesModule } from "./common/features/features.module";
import { JobsModule } from "./common/jobs/jobs.module";
import { MailModule } from "./common/mail/mail.module";
import { RbacModule } from "./common/rbac/rbac.module";
import { StorageModule } from "./common/storage/storage.module";
import { validateEnv } from "./common/config/env";
import { AuthModule } from "./modules/auth/auth.module";
import { BranchModule } from "./modules/branch/branch.module";
import { PosModule } from "./modules/pos/pos.module";
import { ReportsModule } from "./modules/reports/reports.module";
import { InventoryModule } from "./modules/inventory/inventory.module";
import { PurchaseModule } from "./modules/purchase/purchase.module";
import { CatalogModule } from "./modules/catalog/catalog.module";
import { CustomerModule } from "./modules/customer/customer.module";
import { DocumentModule } from "./modules/document/document.module";
import { HealthModule } from "./modules/health/health.module";
import { MemberModule } from "./modules/member/member.module";
import { TenantModule } from "./modules/tenant/tenant.module";
import { PrismaModule } from "./prisma/prisma.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      // The repo keeps a single `.env` at the root; apps/api runs from apps/api.
      envFilePath: ["../../.env", ".env"],
      cache: true,
      validate: validateEnv,
    }),
    PrismaModule,
    AuditModule,
    RbacModule,
    FeaturesModule,
    MailModule,
    StorageModule,
    JobsModule,
    AuthModule,
    TenantModule,
    BranchModule,
    CatalogModule,
    CustomerModule,
    PurchaseModule,
    InventoryModule,
    PosModule,
    ReportsModule,
    OnboardingModule,
    MemberModule,
    DocumentModule,
    HealthModule,
  ],
})
export class AppModule {}
