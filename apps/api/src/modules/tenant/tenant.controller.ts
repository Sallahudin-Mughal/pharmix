import { Body, Controller, Get, Patch, Req } from "@nestjs/common";
import type { Request } from "express";

import { RequirePermissions } from "../../common/auth/decorators";
import { UpdateTenantSettingsDto } from "./dto/update-tenant-settings.dto";
import { TenantService } from "./tenant.service";

@Controller("tenant")
export class TenantController {
  constructor(private readonly tenant: TenantService) {}

  /** The caller's own pharmacy. RLS guarantees it can only be their row. */
  @RequirePermissions("settings.view")
  @Get()
  async get() {
    return this.tenant.get();
  }

  @RequirePermissions("settings.manage")
  @Patch("settings")
  async updateSettings(@Body() dto: UpdateTenantSettingsDto, @Req() request: Request) {
    return this.tenant.updateSettings(dto, request.ip);
  }
}
