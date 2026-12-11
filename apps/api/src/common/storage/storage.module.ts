import { Global, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";

import { LocalStorageService } from "./local-storage.service";
import { StorageService } from "./storage.service";

@Global()
@Module({
  providers: [
    {
      provide: StorageService,
      inject: [ConfigService],
      useFactory: (config: ConfigService) =>
        new LocalStorageService({
          rootDir: config.getOrThrow<string>("UPLOAD_DIR"),
          maxBytes: config.getOrThrow<number>("UPLOAD_MAX_BYTES"),
        }),
    },
  ],
  exports: [StorageService],
})
export class StorageModule {}
