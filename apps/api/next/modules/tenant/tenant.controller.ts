import type { Request } from "../../common/runtime";

import { UpdateTenantSettingsDto } from "./dto/update-tenant-settings.dto";
import { TenantService } from "./tenant.service";

export class TenantController {
  constructor(private readonly tenant: TenantService) {}

  /** The caller's own pharmacy. RLS guarantees it can only be their row. */

  async get() {
    return this.tenant.get();
  }

  async updateSettings(dto: UpdateTenantSettingsDto, request: Request) {
    return this.tenant.updateSettings(dto, request.ip);
  }
}
