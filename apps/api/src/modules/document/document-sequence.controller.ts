import { Body, Controller, Get, Param, Patch, Post, Req } from "@nestjs/common";
import type { Request } from "express";

import { RequirePermissions } from "../../common/auth/decorators";
import { DocumentSequenceService } from "./document-sequence.service";
import { AllocateDocumentNumberDto, UpdateSequenceDto } from "./dto/document.dto";

@Controller("document-sequences")
export class DocumentSequenceController {
  constructor(private readonly sequences: DocumentSequenceService) {}

  @RequirePermissions("document.sequence.view")
  @Get()
  async list() {
    return { sequences: await this.sequences.list() };
  }

  @RequirePermissions("document.sequence.manage")
  @Post("next")
  async next(@Body() dto: AllocateDocumentNumberDto) {
    return this.sequences.allocateOne(dto);
  }

  @RequirePermissions("document.sequence.manage")
  @Patch(":id")
  async configure(
    @Param("id") id: string,
    @Body() dto: UpdateSequenceDto,
    @Req() request: Request,
  ) {
    return this.sequences.configure(id, dto, request.ip);
  }
}
