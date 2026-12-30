import type { Request } from "../../common/runtime";

import { BranchService } from "./branch.service";
import { CreateBranchDto, UpdateBranchDto } from "./dto/branch.dto";

export class BranchController {
  constructor(private readonly branches: BranchService) {}

  async list() {
    return { branches: await this.branches.list() };
  }

  async create(dto: CreateBranchDto, request: Request) {
    return this.branches.create(dto, request.ip);
  }

  async update(id: string, dto: UpdateBranchDto, request: Request) {
    return this.branches.update(id, dto, request.ip);
  }

  async deactivate(id: string, request: Request) {
    return this.branches.deactivate(id, request.ip);
  }
}
