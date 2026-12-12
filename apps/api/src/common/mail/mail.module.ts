import { Global, Module } from "@nestjs/common";

import { DevMailService, MailService } from "./dev-mail.service";

/** Global so auth, invites and future notifications share one transport. */
@Global()
@Module({
  providers: [{ provide: MailService, useClass: DevMailService }],
  exports: [MailService],
})
export class MailModule {}
