import type { Request } from "../../common/runtime";

import { InviteMemberDto, SetBranchAccessDto, UpdateMemberDto } from "./dto/member.dto";
import { MemberService } from "./member.service";

export class MemberController {
  constructor(private readonly members: MemberService) {}

  async list() {
    return { members: await this.members.list() };
  }

  async invite(dto: InviteMemberDto, request: Request) {
    return this.members.invite(dto, { ip: request.ip, origin: request.headers.origin });
  }

  async renewInvite(id: string, request: Request) {
    return this.members.renewInvite(id, { ip: request.ip, origin: request.headers.origin });
  }

  async update(id: string, dto: UpdateMemberDto, request: Request) {
    return this.members.update(id, dto, {
      ip: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }

  async remove(id: string, request: Request) {
    await this.members.remove(id, { ip: request.ip });
  }

  async setBranches(id: string, dto: SetBranchAccessDto, request: Request) {
    return this.members.setBranches(id, dto, {
      ip: request.ip,
      userAgent: request.headers["user-agent"],
    });
  }
}
