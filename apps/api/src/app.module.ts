import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";

import { JobsModule } from "./common/jobs/jobs.module";
import { StorageModule } from "./common/storage/storage.module";
import { validateEnv } from "./common/config/env";
import { HealthModule } from "./modules/health/health.module";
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
    StorageModule,
    JobsModule,
    HealthModule,
  ],
})
export class AppModule {}
