import { Body, Controller, Delete, Get, Param, Patch, Post, Req } from "@nestjs/common";
import type { Request } from "express";

import { RequirePermissions } from "../../common/auth/decorators";
import { BranchService } from "./branch.service";
import { CreateBranchDto, UpdateBranchDto } from "./dto/branch.dto";

@Controller("branches")
export class BranchController {
  constructor(private readonly branches: BranchService) {}

  @RequirePermissions("branch.view")
  @Get()
  async list() {
    return { branches: await this.branches.list() };
  }

  @RequirePermissions("branch.manage")
  @Post()
  async create(@Body() dto: CreateBranchDto, @Req() request: Request) {
    return this.branches.create(dto, request.ip);
  }

  @RequirePermissions("branch.manage")
  @Patch(":id")
  async update(@Param("id") id: string, @Body() dto: UpdateBranchDto, @Req() request: Request) {
    return this.branches.update(id, dto, request.ip);
  }

  @RequirePermissions("branch.manage")
  @Delete(":id")
  async deactivate(@Param("id") id: string, @Req() request: Request) {
    return this.branches.deactivate(id, request.ip);
  }
}
