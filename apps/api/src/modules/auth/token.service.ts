import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { UserRole, type User } from "@prisma/client";
import { createHash, randomBytes } from "node:crypto";

import type { AccessTokenPayload } from "../../common/auth/auth.types";

export interface OpaqueToken {
  /** Value handed to the client. Never stored. */
  token: string;
  /** SHA-256 hex digest stored in the database. */
  hash: string;
  expiresAt: Date;
}

const ROLE_VALUES = new Set<string>(Object.values(UserRole));

/**
 * Access tokens are short-lived JWTs. Refresh and reset tokens are opaque
 * (random 256-bit) values, stored only as SHA-256 hashes.
 *
 * Opaque tokens are prefixed with their purpose and tenant id:
 *
 *   r1.<tenant-uuid>.<secret>   refresh
 *   p1.<tenant-uuid>.<secret>   password reset
 *
 * The tenant id is not a secret; it lets login-refresh and reset flows set the
 * RLS context before looking the token hash up in a tenant table.
 */
@Injectable()
export class TokenService {
  readonly accessTtlSeconds: number;
  readonly refreshTtlMs: number;
  readonly resetTtlMs: number;
  readonly inviteTtlMs: number;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.accessTtlSeconds = config.get<number>("ACCESS_TOKEN_TTL_MINUTES", 15) * 60;
    this.refreshTtlMs = config.get<number>("REFRESH_TOKEN_TTL_DAYS", 30) * 24 * 60 * 60 * 1000;
    this.resetTtlMs = config.get<number>("PASSWORD_RESET_TTL_MINUTES", 30) * 60 * 1000;
    this.inviteTtlMs = config.get<number>("INVITE_TTL_DAYS", 7) * 24 * 60 * 60 * 1000;
  }

  signAccess(user: Pick<User, "id" | "tenantId" | "role">): Promise<string> {
    return this.jwt.signAsync(
      { tid: user.tenantId, role: user.role, typ: "access" },
      { subject: user.id, expiresIn: this.accessTtlSeconds },
    );
  }

  async verifyAccess(token: string): Promise<AccessTokenPayload> {
    let payload: AccessTokenPayload;

    try {
      payload = await this.jwt.verifyAsync<AccessTokenPayload>(token);
    } catch {
      throw new UnauthorizedException("Invalid or expired access token");
    }

    if (
      payload.typ !== "access" ||
      typeof payload.sub !== "string" ||
      typeof payload.tid !== "string" ||
      typeof payload.role !== "string" ||
      !ROLE_VALUES.has(payload.role)
    ) {
      throw new UnauthorizedException("Invalid access token");
    }

    return payload;
  }

  createRefreshToken(tenantId: string): OpaqueToken {
    return this.createOpaqueToken("r1", tenantId, this.refreshTtlMs);
  }

  createResetToken(tenantId: string): OpaqueToken {
    return this.createOpaqueToken("p1", tenantId, this.resetTtlMs);
  }

  createInviteToken(tenantId: string): OpaqueToken {
    return this.createOpaqueToken("i1", tenantId, this.inviteTtlMs);
  }

  /** Returns the tenant id and stored hash, or null when the token is malformed. */
  parseOpaqueToken(
    token: string | undefined,
    prefix: "r1" | "p1" | "i1",
  ): {
    tenantId: string;
    hash: string;
  } | null {
    if (!token) return null;

    const [actualPrefix, tenantId, secret, ...rest] = token.split(".");
    if (
      rest.length > 0 ||
      actualPrefix !== prefix ||
      !tenantId ||
      !secret ||
      secret.length < 32 ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(tenantId)
    ) {
      return null;
    }

    return { tenantId, hash: this.hashToken(token) };
  }

  hashToken(token: string): string {
    return createHash("sha256").update(token).digest("hex");
  }

  private createOpaqueToken(prefix: string, tenantId: string, ttlMs: number): OpaqueToken {
    const secret = randomBytes(32).toString("base64url");
    const token = `${prefix}.${tenantId}.${secret}`;
    return {
      token,
      hash: this.hashToken(token),
      expiresAt: new Date(Date.now() + ttlMs),
    };
  }
}
