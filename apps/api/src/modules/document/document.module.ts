import { Module } from "@nestjs/common";

import { DocumentSequenceController } from "./document-sequence.controller";
import { DocumentSequenceService } from "./document-sequence.service";

@Module({
  controllers: [DocumentSequenceController],
  providers: [DocumentSequenceService],
  exports: [DocumentSequenceService],
})
export class DocumentModule {}
