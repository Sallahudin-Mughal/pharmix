import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Prisma, UserRole, UserStatus } from "@prisma/client";
import { randomBytes } from "node:crypto";

import { AuditService } from "../../common/audit/audit.service";
import { hashPassword } from "../../common/crypto/password";
import { MailService } from "../../common/mail/dev-mail.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import { normalizeEmail } from "../auth/slug";
import { TokenService } from "../auth/token.service";
import type { InviteMemberDto, SetBranchAccessDto, UpdateMemberDto } from "./dto/member.dto";

export const memberSelect = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
  branchAccess: {
    select: {
      branch: { select: { id: true, code: true, name: true, isActive: true } },
    },
  },
} satisfies Prisma.UserSelect;

export interface MemberMeta {
  ip?: string;
  userAgent?: string;
}

@Injectable()
export class MemberService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly context: TenantContext,
    private readonly audit: AuditService,
    private readonly tokens: TokenService,
    private readonly mail: MailService,
    private readonly config: ConfigService,
  ) {}

  async list() {
    return this.prisma.db.user.findMany({
      orderBy: [{ role: "asc" }, { fullName: "asc" }],
      select: memberSelect,
    });
  }

  async invite(dto: InviteMemberDto, meta: MemberMeta) {
    const auth = this.context.require();
    const tenantId = auth.tenantId;
    const email = normalizeEmail(dto.email);

    if (dto.role === UserRole.SUPER_ADMIN) {
      throw new BadRequestException("A tenant cannot invite a platform administrator");
    }
    if (dto.role === UserRole.OWNER && auth.role !== UserRole.OWNER) {
      throw new ForbiddenException("Only an owner can invite another owner");
    }

    const invite = this.tokens.createInviteToken(tenantId);
    // Invited users cannot sign in until they accept; this hash is never shown.
    const lockedPassword = hashPassword(randomBytes(32).toString("hex"));

    const created = await this.prisma.withTenant(tenantId, async (tx) => {
      const existing = await tx.user.findUnique({
        where: { tenantId_email: { tenantId, email } },
        select: { id: true },
      });
      if (existing) {
        throw new ConflictException("That email is already on your team");
      }

      const branchIds =
        dto.branchIds && dto.branchIds.length > 0
          ? dto.branchIds
          : (await tx.branch.findMany({ where: { isActive: true }, select: { id: true } })).map(
              (branch) => branch.id,
            );

      if (branchIds.length === 0) {
        throw new BadRequestException("Create a branch before inviting staff");
      }

      const validBranches = await tx.branch.count({
        where: { id: { in: branchIds }, isActive: true },
      });
      if (validBranches !== branchIds.length) {
        throw new BadRequestException("One or more selected branches are not available");
      }

      const user = await tx.user.create({
        data: {
          tenantId,
          email,
          passwordHash: lockedPassword,
          fullName: dto.fullName.trim(),
          role: dto.role,
          status: UserStatus.INVITED,
        },
        select: memberSelect,
      });

      await tx.userBranchAccess.createMany({
        data: branchIds.map((branchId) => ({ tenantId, userId: user.id, branchId })),
      });

      await tx.userInvite.create({
        data: {
          tenantId,
          userId: user.id,
          tokenHash: invite.hash,
          expiresAt: invite.expiresAt,
        },
      });

      await this.audit.record(tx, {
        tenantId,
        actorUserId: auth.userId,
        action: "USER_INVITED",
        entityType: "user",
        entityId: user.id,
        after: { email, role: dto.role, branches: branchIds.length },
        ip: meta.ip,
      });

      return { user, branchIds };
    });

    const origin = this.config.get<string>("WEB_ORIGIN") ?? "http://localhost:3000";
    const link = `${origin}/accept-invite?token=${encodeURIComponent(invite.token)}`;

    await this.mail.send({
      to: email,
      subject: "You are invited to Pharmix",
      text: [
        `Hello ${created.user.fullName},`,
        "",
        "You have been invited to join your pharmacy's Pharmix workspace.",
        `Open this link within ${this.config.get<number>("INVITE_TTL_DAYS", 7)} days to set your password:`,
        link,
        "",
        "If you were not expecting this invitation, you can ignore this email.",
      ].join("\n"),
    });

    return {
      message: "Invitation sent.",
      member: created.user,
      ...(this.config.get<string>("NODE_ENV") !== "production" ? { devToken: invite.token } : {}),
    };
  }

  async update(id: string, dto: UpdateMemberDto, meta: MemberMeta) {
    const auth = this.context.require();

    if (auth.role !== UserRole.OWNER) {
      throw new ForbiddenException("Only an owner can change roles or suspend accounts");
    }
    if (dto.role === UserRole.SUPER_ADMIN) {
      throw new BadRequestException("A tenant cannot grant the platform administrator role");
    }
    if (id === auth.userId && dto.status && dto.status !== UserStatus.ACTIVE) {
      throw new BadRequestException("You cannot suspend your own account");
    }

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const before = await tx.user.findUnique({ where: { id }, select: memberSelect });
      if (!before) throw new NotFoundException("Staff member not found");

      if (before.role === UserRole.OWNER && dto.role && dto.role !== UserRole.OWNER) {
        const owners = await tx.user.count({
          where: { role: UserRole.OWNER, status: UserStatus.ACTIVE },
        });
        if (owners <= 1) {
          throw new BadRequestException("A pharmacy needs at least one active owner");
        }
      }

      const after = await tx.user.update({
        where: { id },
        data: {
          ...(dto.role !== undefined ? { role: dto.role } : {}),
          ...(dto.status !== undefined ? { status: dto.status } : {}),
        },
        select: memberSelect,
      });

      if (dto.status && dto.status !== UserStatus.ACTIVE) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "MEMBER_UPDATED",
        entityType: "user",
        entityId: id,
        before: { role: before.role, status: before.status },
        after: { role: after.role, status: after.status },
        ip: meta.ip,
      });

      return after;
    });
  }

  async setBranches(id: string, dto: SetBranchAccessDto, meta: MemberMeta) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const user = await tx.user.findUnique({ where: { id }, select: { id: true } });
      if (!user) throw new NotFoundException("Staff member not found");

      const valid = await tx.branch.count({
        where: { id: { in: dto.branchIds }, isActive: true },
      });
      if (valid !== dto.branchIds.length) {
        throw new BadRequestException("One or more selected branches are not available");
      }

      await tx.userBranchAccess.deleteMany({ where: { userId: id } });
      await tx.userBranchAccess.createMany({
        data: dto.branchIds.map((branchId) => ({ tenantId: auth.tenantId, userId: id, branchId })),
      });

      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "MEMBER_BRANCHES_UPDATED",
        entityType: "user",
        entityId: id,
        after: { branches: dto.branchIds },
        ip: meta.ip,
      });

      return tx.user.findUniqueOrThrow({ where: { id }, select: memberSelect });
    });
  }
}
