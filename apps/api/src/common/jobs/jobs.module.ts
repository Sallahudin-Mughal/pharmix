import { Global, Module } from "@nestjs/common";

import { JobService } from "./job.service";
import { SimpleJobService } from "./simple-job.service";

@Global()
@Module({
  providers: [{ provide: JobService, useClass: SimpleJobService }],
  exports: [JobService],
})
export class JobsModule {}
