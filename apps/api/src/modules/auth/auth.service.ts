import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { BusinessType, Prisma, UserStatus, type UserRole } from "@prisma/client";

import { AuditService } from "../../common/audit/audit.service";
import { PermissionsService } from "../../common/auth/permissions.service";
import { hashPassword, verifyPassword } from "../../common/crypto/password";
import { assertActive } from "../../common/auth/suspension";
import { FeaturesService, type FeatureMap } from "../../common/features/features.service";
import { MailService } from "../../common/mail/dev-mail.service";
import { TenantContext } from "../../common/tenant/tenant-context";
import { PrismaService } from "../../prisma/prisma.service";
import type { AcceptInviteDto, ForgotPasswordDto, ResetPasswordDto } from "./dto/password.dto";
import type { LoginDto } from "./dto/login.dto";
import type { SignupDto } from "./dto/signup.dto";
import { randomUUID } from "node:crypto";

import { normalizeEmail, normalizeSlug, slugFromName } from "./slug";
import { TokenService, type OpaqueToken } from "./token.service";

export interface RequestMeta {
  ip?: string;
  userAgent?: string;
}

interface PublicTenant {
  id: string;
  name: string;
  slug: string;
  businessType: BusinessType;
  fbrIntegrationRequired: boolean;
  defaultWarrantyTerms: string;
}

interface PublicUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export interface SessionResponse {
  accessToken: string;
  refreshToken: string;
  accessExpiresIn: number;
  refreshExpiresIn: number;
  user: PublicUser;
  tenant: PublicTenant;
  permissions: string[];
  features: FeatureMap;
}

export interface MeResponse {
  user: PublicUser;
  tenant: PublicTenant;
  permissions: string[];
  features: FeatureMap;
}

const userSelect = {
  id: true,
  email: true,
  fullName: true,
  role: true,
  status: true,
  lastLoginAt: true,
  createdAt: true,
} satisfies Prisma.UserSelect;

const tenantSelect = {
  id: true,
  name: true,
  slug: true,
  businessType: true,
  fbrIntegrationRequired: true,
  defaultWarrantyTerms: true,
} satisfies Prisma.TenantSelect;

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 10;

/** A real scrypt hash so a missing account costs the same as a wrong password. */
const DUMMY_PASSWORD_HASH = hashPassword("pharmix-timing-equaliser");

@Injectable()
export class AuthService {
  private readonly loginAttempts = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly context: TenantContext,
    private readonly config: ConfigService,
    private readonly features: FeaturesService,
    private readonly permissions: PermissionsService,
  ) {}

  async signup(dto: SignupDto, meta: RequestMeta): Promise<SessionResponse> {
    const tenantId = randomUUID();
    const refresh = this.tokens.createRefreshToken(tenantId);
    const { user, tenant, features } = await this.createPharmacy(dto, meta, tenantId, { refresh });
    return this.session(user, tenant, refresh.token, features);
  }

  async provisionPharmacy(dto: SignupDto, meta: RequestMeta, operator: string) {
    const { tenant, user } = await this.createPharmacy(dto, meta, randomUUID(), { operator });
    return { tenant, ownerEmail: user.email };
  }

  private async createPharmacy(
    dto: SignupDto,
    meta: RequestMeta,
    tenantId: string,
    source: { refresh: OpaqueToken } | { operator: string },
  ): Promise<{ user: PublicUser; tenant: PublicTenant; features: FeatureMap }> {
    const email = normalizeEmail(dto.email);
    const passwordHash = hashPassword(dto.password);
    const requestedSlug = dto.slug;
    const slug = requestedSlug ?? (await this.freeSlug(slugFromName(dto.businessName)));

    const userId = randomUUID();

    try {
      return await this.prisma.transaction(async (tx) => {
        // Signup is the one flow that creates the tenant, so the RLS context is
        // the new tenant id itself.
        await this.prisma.setTenant(tx, tenantId);

        const tenant = await tx.tenant.create({
          data: {
            id: tenantId,
            name: dto.businessName.trim(),
            slug,
            businessType: dto.businessType ?? BusinessType.RETAIL,
            fbrIntegrationRequired: dto.fbrIntegrationRequired ?? false,
          },
          select: tenantSelect,
        });

        await tx.tenantDirectory.create({ data: { tenantId, slug } });

        const branch = await tx.branch.create({
          data: { tenantId, name: tenant.name, code: "MAIN" },
          select: { id: true },
        });

        const user = await tx.user.create({
          data: {
            id: userId,
            tenantId,
            email,
            passwordHash,
            fullName: dto.fullName.trim(),
            role: "OWNER",
            status: UserStatus.ACTIVE,
          },
          select: userSelect,
        });

        await tx.userBranchAccess.create({ data: { tenantId, userId, branchId: branch.id } });
        await this.features.sync(tx, tenantId, tenant.businessType);

        if ("refresh" in source)
          await tx.refreshToken.create({
            data: {
              tenantId,
              userId,
              tokenHash: source.refresh.hash,
              expiresAt: source.refresh.expiresAt,
              ip: meta.ip ?? null,
              userAgent: meta.userAgent ?? null,
            },
          });

        await this.audit.record(tx, {
          tenantId,
          actorUserId: "operator" in source ? undefined : userId,
          action: "operator" in source ? "platform.create_pharmacy" : "TENANT_SIGNED_UP",
          entityType: "operator" in source ? "Platform" : "tenant",
          entityId: tenantId,
          after: {
            name: tenant.name,
            slug: tenant.slug,
            ownerEmail: email,
            ...("operator" in source
              ? { operator: source.operator, reason: "New pharmacy onboarded" }
              : {}),
          },
          ip: meta.ip,
        });

        return {
          tenant,
          user,
          features: await this.features.read(tx, tenant.id, tenant.businessType),
        };
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new ConflictException("That pharmacy code is already taken");
      }
      throw error;
    }
  }

  async login(dto: LoginDto, meta: RequestMeta): Promise<SessionResponse> {
    const email = normalizeEmail(dto.email);
    const throttleKey = `${dto.slug}:${email}`;
    this.assertNotThrottled(throttleKey);

    const directory = await this.prisma.raw.tenantDirectory.findUnique({
      where: { slug: dto.slug },
    });

    // Unknown pharmacy: still burn one scrypt call, then fail identically.
    if (!directory) {
      verifyPassword(dto.password, DUMMY_PASSWORD_HASH);
      this.recordFailure(throttleKey);
      throw new UnauthorizedException("Invalid pharmacy code, email or password");
    }

    const tenantId = directory.tenantId;

    const result = await this.prisma.withTenant(tenantId, async (tx) => {
      const user = await tx.user.findUnique({
        where: { tenantId_email: { tenantId, email } },
      });

      if (!user) {
        verifyPassword(dto.password, DUMMY_PASSWORD_HASH);
        return null;
      }

      if (!verifyPassword(dto.password, user.passwordHash)) {
        return null;
      }

      await assertActive(tx, tenantId);
      if (user.status === UserStatus.SUSPENDED) {
        throw new ForbiddenException("This account is suspended");
      }

      if (user.status !== UserStatus.ACTIVE) {
        throw new ForbiddenException("This account has not been activated yet");
      }

      const refresh = this.tokens.createRefreshToken(tenantId);
      await tx.refreshToken.create({
        data: {
          tenantId,
          userId: user.id,
          tokenHash: refresh.hash,
          expiresAt: refresh.expiresAt,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      const updated = await tx.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
        select: userSelect,
      });

      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: tenantId },
        select: tenantSelect,
      });

      const features = await this.features.read(tx, tenant.id, tenant.businessType);

      await this.audit.record(tx, {
        tenantId,
        actorUserId: user.id,
        action: "USER_LOGGED_IN",
        entityType: "user",
        entityId: user.id,
        ip: meta.ip,
      });

      return { user: updated, tenant, refreshToken: refresh.token, features };
    });

    if (!result) {
      this.recordFailure(throttleKey);
      throw new UnauthorizedException("Invalid pharmacy code, email or password");
    }

    this.loginAttempts.delete(throttleKey);
    return this.session(result.user, result.tenant, result.refreshToken, result.features);
  }

  async refresh(rawToken: string | undefined, meta: RequestMeta): Promise<SessionResponse> {
    const parsed = this.tokens.parseOpaqueToken(rawToken, "r1");
    if (!parsed) {
      throw new UnauthorizedException("Invalid refresh token");
    }

    const rotated = await this.prisma.withTenant(
      parsed.tenantId,
      async (tx) => {
        await assertActive(tx, parsed.tenantId);
        const stored = await tx.refreshToken.findUnique({ where: { tokenHash: parsed.hash } });
        if (!stored || stored.revokedAt || stored.expiresAt.getTime() <= Date.now()) {
          return null;
        }

        const user = await tx.user.findUnique({
          where: { id: stored.userId },
          select: userSelect,
        });
        if (!user || user.status !== UserStatus.ACTIVE) {
          return null;
        }

        const next = this.tokens.createRefreshToken(parsed.tenantId);
        const claimed = await tx.refreshToken.updateMany({
          where: { id: stored.id, revokedAt: null, expiresAt: { gt: new Date() } },
          data: { revokedAt: new Date() },
        });
        if (claimed.count === 0) return null;
        await tx.refreshToken.create({
          data: {
            tenantId: parsed.tenantId,
            userId: stored.userId,
            tokenHash: next.hash,
            expiresAt: next.expiresAt,
            ip: meta.ip ?? null,
            userAgent: meta.userAgent ?? stored.userAgent,
          },
        });

        const tenant = await tx.tenant.findUniqueOrThrow({
          where: { id: parsed.tenantId },
          select: tenantSelect,
        });

        return {
          user,
          tenant,
          refreshToken: next.token,
          features: await this.features.read(tx, tenant.id, tenant.businessType),
        };
      },
      { timeout: 15000 },
    );

    if (!rotated) {
      throw new UnauthorizedException("Refresh token expired or revoked");
    }

    return this.session(rotated.user, rotated.tenant, rotated.refreshToken, rotated.features);
  }

  async logout(rawToken: string | undefined, meta: RequestMeta): Promise<{ ok: true }> {
    const parsed = this.tokens.parseOpaqueToken(rawToken, "r1");
    if (!parsed) return { ok: true };

    await this.prisma.withTenant(parsed.tenantId, async (tx) => {
      const stored = await tx.refreshToken.findUnique({ where: { tokenHash: parsed.hash } });
      if (!stored || stored.revokedAt) return;

      await tx.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(tx, {
        tenantId: parsed.tenantId,
        actorUserId: stored.userId,
        action: "USER_LOGGED_OUT",
        entityType: "user",
        entityId: stored.userId,
        ip: meta.ip,
      });
    });

    return { ok: true };
  }

  async forgotPassword(dto: ForgotPasswordDto): Promise<{ message: string; devToken?: string }> {
    const email = normalizeEmail(dto.email);
    const generic = {
      message: "If that account exists, a password reset link has been sent.",
    } as { message: string; devToken?: string };

    const directory = await this.prisma.raw.tenantDirectory.findUnique({
      where: { slug: dto.slug },
    });
    if (!directory) return generic;

    const reset = this.tokens.createResetToken(directory.tenantId);

    const user = await this.prisma.withTenant(directory.tenantId, async (tx) => {
      const found = await tx.user.findUnique({
        where: { tenantId_email: { tenantId: directory.tenantId, email } },
        select: { id: true, email: true, fullName: true, status: true },
      });
      if (!found || found.status === UserStatus.SUSPENDED) return null;

      // One active reset link per user.
      await tx.passwordResetToken.deleteMany({ where: { userId: found.id, usedAt: null } });
      await tx.passwordResetToken.create({
        data: {
          tenantId: directory.tenantId,
          userId: found.id,
          tokenHash: reset.hash,
          expiresAt: reset.expiresAt,
        },
      });

      await this.audit.record(tx, {
        tenantId: directory.tenantId,
        actorUserId: found.id,
        action: "PASSWORD_RESET_REQUESTED",
        entityType: "user",
        entityId: found.id,
      });

      return found;
    });

    if (!user) return generic;

    const origin = this.config.get<string>("WEB_ORIGIN") ?? "http://localhost:3000";
    const link = `${origin}/reset-password?token=${encodeURIComponent(reset.token)}`;

    await this.mail.send({
      to: user.email,
      subject: "Reset your Pharmix password",
      text: [
        `Hello ${user.fullName},`,
        "",
        "A password reset was requested for your Pharmix account.",
        `Open this link within ${this.config.get<number>("PASSWORD_RESET_TTL_MINUTES", 30)} minutes:`,
        link,
        "",
        "If you did not request this, you can ignore this email.",
      ].join("\n"),
    });

    if (this.config.get<string>("NODE_ENV") !== "production") {
      generic.devToken = reset.token;
    }

    return generic;
  }

  async resetPassword(dto: ResetPasswordDto): Promise<{ message: string }> {
    const parsed = this.tokens.parseOpaqueToken(dto.token, "p1");
    if (!parsed) {
      throw new BadRequestException("This reset link is invalid or has expired");
    }

    const passwordHash = hashPassword(dto.password);

    const ok = await this.prisma.withTenant(parsed.tenantId, async (tx) => {
      const stored = await tx.passwordResetToken.findUnique({
        where: { tokenHash: parsed.hash },
      });

      if (!stored || stored.usedAt || stored.expiresAt.getTime() <= Date.now()) {
        return false;
      }

      await tx.user.update({
        where: { id: stored.userId },
        data: { passwordHash },
      });
      await tx.passwordResetToken.update({
        where: { id: stored.id },
        data: { usedAt: new Date() },
      });
      // Every session dies after a password reset.
      await tx.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await this.audit.record(tx, {
        tenantId: parsed.tenantId,
        actorUserId: stored.userId,
        action: "PASSWORD_RESET_COMPLETED",
        entityType: "user",
        entityId: stored.userId,
      });

      return true;
    });

    if (!ok) {
      throw new BadRequestException("This reset link is invalid or has expired");
    }

    return { message: "Password updated. You can sign in now." };
  }

  async checkSlug(raw: string): Promise<{ slug: string; available: boolean }> {
    const slug = normalizeSlug(raw);
    if (!/^(?=.{3,32}$)[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
      return { slug, available: false };
    }
    const taken = await this.prisma.raw.tenantDirectory.findUnique({ where: { slug } });
    return { slug, available: !taken };
  }

  async me(): Promise<MeResponse> {
    const auth = this.context.require();

    return this.prisma.withTenant(auth.tenantId, async (tx) => {
      const user = await tx.user.findUnique({ where: { id: auth.userId }, select: userSelect });
      const tenant = await tx.tenant.findUnique({
        where: { id: auth.tenantId },
        select: tenantSelect,
      });

      if (!user || !tenant) {
        throw new UnauthorizedException("Your account no longer exists");
      }

      return {
        user,
        tenant,
        permissions: this.permissions.forRole(user.role),
        features: await this.features.read(tx, tenant.id, tenant.businessType),
      };
    });
  }

  async acceptInvite(dto: AcceptInviteDto, meta: RequestMeta): Promise<SessionResponse> {
    const parsed = this.tokens.parseOpaqueToken(dto.token, "i1");
    if (!parsed) {
      throw new BadRequestException("This invite link is invalid or has expired");
    }

    const passwordHash = hashPassword(dto.password);

    const accepted = await this.prisma.withTenant(parsed.tenantId, async (tx) => {
      await assertActive(tx, parsed.tenantId);
      const invite = await tx.userInvite.findUnique({ where: { tokenHash: parsed.hash } });
      if (!invite || invite.acceptedAt || invite.expiresAt.getTime() <= Date.now()) {
        return null;
      }

      const activated = await tx.user.updateMany({
        where: { id: invite.userId, status: UserStatus.INVITED },
        data: {
          passwordHash,
          status: UserStatus.ACTIVE,
          ...(dto.fullName?.trim() ? { fullName: dto.fullName.trim() } : {}),
        },
      });
      if (activated.count === 0) return null;
      // A renewal can replace the invite while acceptance waits for the user row.
      const claimed = await tx.userInvite.updateMany({
        where: {
          id: invite.id,
          tokenHash: parsed.hash,
          acceptedAt: null,
          expiresAt: { gt: new Date() },
        },
        data: { acceptedAt: new Date() },
      });
      if (claimed.count === 0) {
        throw new BadRequestException("This invite link is invalid or has expired");
      }
      const updated = await tx.user.findUniqueOrThrow({
        where: { id: invite.userId },
        select: userSelect,
      });

      const refresh = this.tokens.createRefreshToken(parsed.tenantId);
      await tx.refreshToken.create({
        data: {
          tenantId: parsed.tenantId,
          userId: updated.id,
          tokenHash: refresh.hash,
          expiresAt: refresh.expiresAt,
          ip: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
        },
      });

      const tenant = await tx.tenant.findUniqueOrThrow({
        where: { id: parsed.tenantId },
        select: tenantSelect,
      });

      await this.audit.record(tx, {
        tenantId: parsed.tenantId,
        actorUserId: updated.id,
        action: "INVITE_ACCEPTED",
        entityType: "user",
        entityId: updated.id,
        ip: meta.ip,
      });

      return {
        user: updated,
        tenant,
        refreshToken: refresh.token,
        features: await this.features.read(tx, tenant.id, tenant.businessType),
      };
    });

    if (!accepted) {
      throw new BadRequestException("This invite link is invalid or has expired");
    }

    return this.session(accepted.user, accepted.tenant, accepted.refreshToken, accepted.features);
  }

  private async session(
    user: PublicUser,
    tenant: PublicTenant,
    refreshToken: string,
    features: FeatureMap,
  ): Promise<SessionResponse> {
    const accessToken = await this.tokens.signAccess({
      id: user.id,
      tenantId: tenant.id,
      role: user.role,
    });

    return {
      accessToken,
      refreshToken,
      accessExpiresIn: this.tokens.accessTtlSeconds,
      refreshExpiresIn: Math.floor(this.tokens.refreshTtlMs / 1000),
      user,
      tenant,
      permissions: this.permissions.forRole(user.role),
      features,
    };
  }

  private async freeSlug(base: string): Promise<string> {
    let candidate = base;

    for (let suffix = 2; suffix <= 50; suffix += 1) {
      const taken = await this.prisma.raw.tenantDirectory.findUnique({
        where: { slug: candidate },
      });
      if (!taken) return candidate;

      const tail = `-${suffix}`;
      candidate = `${base.slice(0, 32 - tail.length).replace(/-+$/g, "")}${tail}`;
    }

    return `${base.slice(0, 24).replace(/-+$/g, "")}-${randomUUID().slice(0, 6)}`;
  }

  private assertNotThrottled(key: string): void {
    const entry = this.loginAttempts.get(key);
    if (!entry) return;

    if (entry.resetAt <= Date.now()) {
      this.loginAttempts.delete(key);
      return;
    }

    if (entry.count >= LOGIN_MAX_ATTEMPTS) {
      throw new HttpException(
        "Too many attempts. Try again in a few minutes.",
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }

  private recordFailure(key: string): void {
    const now = Date.now();
    if (this.loginAttempts.size > 5_000) this.loginAttempts.clear();
    const entry = this.loginAttempts.get(key);

    if (!entry || entry.resetAt <= now) {
      this.loginAttempts.set(key, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
      return;
    }

    entry.count += 1;
  }
}
