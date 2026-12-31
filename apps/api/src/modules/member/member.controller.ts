import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import type { Request } from "express";

import { RequirePermissions } from "../../common/auth/decorators";
import { InviteMemberDto, SetBranchAccessDto, UpdateMemberDto } from "./dto/member.dto";
import { MemberService } from "./member.service";

@Controller("tenant/members")
export class MemberController {
  constructor(private readonly members: MemberService) {}

  @RequirePermissions("member.view")
  @Get()
  async list() {
    return { members: await this.members.list() };
  }

  @RequirePermissions("member.invite")
  @Post("invite")
  @Header("Cache-Control", "no-store")
  async invite(@Body() dto: InviteMemberDto, @Req() request: Request) {
    return this.members.invite(dto, { ip: request.ip, origin: request.headers.origin });
  }

  @RequirePermissions("member.invite")
  @Post(":id/invite-link")
  @Header("Cache-Control", "no-store")
  async renewInvite(@Param("id", ParseUUIDPipe) id: string, @Req() request: Request) {
    return this.members.renewInvite(id, { ip: request.ip, origin: request.headers.origin });
  }

  @RequirePermissions("member.manage")
  @Patch(":id")
  async update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateMemberDto,
    @Req() request: Request,
  ) {
    return this.members.update(id, dto, {
      ip: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  @RequirePermissions("member.manage")
  @Delete(":id")
  @HttpCode(204)
  async remove(@Param("id", ParseUUIDPipe) id: string, @Req() request: Request) {
    await this.members.remove(id, { ip: request.ip });
  }

  @RequirePermissions("member.manage")
  @Put(":id/branches")
  async setBranches(
    @Param("id") id: string,
    @Body() dto: SetBranchAccessDto,
    @Req() request: Request,
  ) {
    return this.members.setBranches(id, dto, {
      ip: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }
}
