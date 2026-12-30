import type { Request } from "../../common/runtime";

import { DocumentSequenceService } from "./document-sequence.service";
import { AllocateDocumentNumberDto, UpdateSequenceDto } from "./dto/document.dto";

export class DocumentSequenceController {
  constructor(private readonly sequences: DocumentSequenceService) {}

  async list() {
    return { sequences: await this.sequences.list() };
  }

  async next(dto: AllocateDocumentNumberDto) {
    return this.sequences.allocateOne(dto);
  }

  async configure(id: string, dto: UpdateSequenceDto, request: Request) {
    return this.sequences.configure(id, dto, request.ip);
  }
}
