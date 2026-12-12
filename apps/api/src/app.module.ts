import { Module } from "@nestjs/common";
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
    MemberModule,
    DocumentModule,
    HealthModule,
  ],
})
export class AppModule {}
