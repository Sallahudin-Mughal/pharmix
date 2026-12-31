import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from "../../common/runtime";
import { ConfigService } from "../../common/runtime";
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
  phone: true,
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
  origin?: string;
}

async function replaceBranchAccess(
  tx: Prisma.TransactionClient,
  tenantId: string,
  userId: string,
  branchIds: string[],
) {
  const valid = await tx.branch.count({ where: { id: { in: branchIds }, isActive: true } });
  if (valid !== branchIds.length) {
    throw new BadRequestException("One or more selected branches are not available");
  }
  await tx.userBranchAccess.deleteMany({ where: { userId } });
  await tx.userBranchAccess.createMany({
    data: branchIds.map((branchId) => ({ tenantId, userId, branchId })),
  });
}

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
    const development = this.config.get<string>("NODE_ENV") !== "production";
    const inviteUrl = this.inviteLink(invite.token, meta);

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
          phone: dto.phone,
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
        after: { email, phone: dto.phone, role: dto.role, branches: branchIds.length },
        ip: meta.ip,
      });

      return user;
    });

    await this.mail.send({
      to: email,
      subject: "You are invited to Pharmix",
      text: [
        `Hello ${created.fullName},`,
        "",
        "You have been invited to join your pharmacy's Pharmix workspace.",
        `Open this link within ${this.config.get<number>("INVITE_TTL_DAYS", 7)} days to set your password:`,
        inviteUrl,
        "",
        "If you were not expecting this invitation, you can ignore this email.",
      ].join("\n"),
    });

    return {
      message: "Invitation created.",
      member: created,
      inviteUrl,
      ...(development ? { devToken: invite.token } : {}),
    };
  }

  async renewInvite(userId: string, meta: MemberMeta) {
    const { tenantId, userId: actorUserId, role } = this.context.require();
    const invite = this.tokens.createInviteToken(tenantId);
    const inviteUrl = this.inviteLink(invite.token, meta);
    await this.prisma.withTenant(tenantId, async (tx) => {
      const [member] = await tx.$queryRaw<{ role: UserRole }[]>`
        SELECT role FROM users
        WHERE id = ${userId}::uuid AND tenant_id = ${tenantId}::uuid AND status = 'INVITED'
        FOR UPDATE
      `;
      if (!member) throw new NotFoundException("Pending invitation not found");
      if (
        member.role === UserRole.SUPER_ADMIN ||
        (member.role === UserRole.OWNER && role !== UserRole.OWNER)
      ) {
        throw new ForbiddenException("You cannot renew this invitation");
      }
      await tx.userInvite.deleteMany({ where: { tenantId, userId, acceptedAt: null } });
      await tx.userInvite.create({
        data: { tenantId, userId, tokenHash: invite.hash, expiresAt: invite.expiresAt },
      });
      await this.audit.record(tx, {
        tenantId,
        actorUserId,
        action: "USER_INVITE_RENEWED",
        entityType: "user",
        entityId: userId,
        ip: meta.ip,
      });
    });

    return { inviteUrl };
  }

  private inviteLink(token: string, meta: MemberMeta) {
    const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;
    const development = this.config.get<string>("NODE_ENV") !== "production";
    const configuredOrigin = this.config
      .get<string>("WEB_ORIGIN", "http://localhost:3000")
      .split(",")[0]
      .trim();
    const publicOrigin =
      !development && !process.env.WEB_ORIGIN?.trim() && productionHost
        ? `https://${productionHost}`
        : configuredOrigin;
    const origin =
      development && meta.origin && /^http:\/\/localhost:(3000|3001)$/.test(meta.origin)
        ? meta.origin
        : publicOrigin;
    const link = new URL("/accept-invite", origin);
    link.searchParams.set("token", token);
    return link.toString();
  }

  async update(id: string, dto: UpdateMemberDto, meta: MemberMeta) {
    const auth = this.context.require();

    if (auth.role !== UserRole.OWNER) {
      throw new ForbiddenException("Only an owner can edit staff");
    }
    if (dto.role === UserRole.SUPER_ADMIN) {
      throw new BadRequestException("A tenant cannot grant the platform administrator role");
    }
    if (id === auth.userId && dto.status && dto.status !== UserStatus.ACTIVE) {
      throw new BadRequestException("You cannot suspend your own account");
    }

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${auth.tenantId}::uuid FOR UPDATE`;
      const before = await tx.user.findUnique({
        where: { id, tenantId: auth.tenantId },
        select: memberSelect,
      });
      if (!before) throw new NotFoundException("Staff member not found");
      if (before.role === UserRole.SUPER_ADMIN)
        throw new ForbiddenException("Platform accounts cannot be edited here");
      if (before.status === UserStatus.INVITED && dto.status === UserStatus.ACTIVE) {
        throw new BadRequestException(
          "This staff member must accept the invitation to activate their account",
        );
      }

      const losesOwnerAccess =
        (dto.role != null && dto.role !== UserRole.OWNER) ||
        (dto.status != null && dto.status !== UserStatus.ACTIVE);
      if (
        before.role === UserRole.OWNER &&
        before.status === UserStatus.ACTIVE &&
        losesOwnerAccess
      ) {
        const owners = await tx.user.count({
          where: { tenantId: auth.tenantId, role: UserRole.OWNER, status: UserStatus.ACTIVE },
        });
        if (owners <= 1) {
          throw new BadRequestException("A pharmacy needs at least one active owner");
        }
      }

      if (dto.branchIds) await replaceBranchAccess(tx, auth.tenantId, id, dto.branchIds);

      const after = await tx.user.update({
        where: { id, tenantId: auth.tenantId },
        data: {
          ...(dto.role != null ? { role: dto.role } : {}),
          ...(dto.status != null ? { status: dto.status } : {}),
          ...(dto.fullName != null ? { fullName: dto.fullName } : {}),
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
        before: {
          fullName: before.fullName,
          role: before.role,
          status: before.status,
          branches: before.branchAccess.map(({ branch }) => branch.id),
        },
        after: {
          fullName: after.fullName,
          role: after.role,
          status: after.status,
          branches: after.branchAccess.map(({ branch }) => branch.id),
        },
        ip: meta.ip,
      });

      return after;
    });
  }

  async remove(id: string, meta: MemberMeta) {
    const auth = this.context.require();
    if (auth.role !== UserRole.OWNER)
      throw new ForbiddenException("Only an owner can delete staff");
    if (id === auth.userId) throw new BadRequestException("You cannot delete your own account");

    await this.prisma.withTenant(auth.tenantId, async (tx) => {
      await tx.$queryRaw`SELECT id FROM tenants WHERE id = ${auth.tenantId}::uuid FOR UPDATE`;
      const staff = await tx.user.findUnique({
        where: { id, tenantId: auth.tenantId },
        select: { fullName: true, email: true, role: true, status: true },
      });
      if (!staff) throw new NotFoundException("Staff member not found");
      if (staff.role === UserRole.OWNER || staff.role === UserRole.SUPER_ADMIN) {
        throw new ForbiddenException("Owner and platform accounts cannot be deleted here");
      }
      await tx.user.delete({ where: { id, tenantId: auth.tenantId }, select: { id: true } });
      await this.audit.record(tx, {
        tenantId: auth.tenantId,
        actorUserId: auth.userId,
        action: "MEMBER_DELETED",
        entityType: "user",
        entityId: id,
        before: staff,
        ip: meta.ip,
      });
    });
  }

  async setBranches(id: string, dto: SetBranchAccessDto, meta: MemberMeta) {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const user = await tx.user.findUnique({ where: { id }, select: { id: true } });
      if (!user) throw new NotFoundException("Staff member not found");

      await replaceBranchAccess(tx, auth.tenantId, id, dto.branchIds);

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
