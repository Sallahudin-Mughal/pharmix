import {
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { PrismaService } from "../../prisma/prisma.service";
import { assertActive } from "./suspension";

import { IS_PUBLIC_KEY } from "./decorators";
import type { AuthenticatedRequest } from "./auth.types";

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly db: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    if (!request.auth) {
      throw new UnauthorizedException("Authentication required");
    }

    const { tenantId, userId, role } = request.auth;
    await this.db.withTenant(tenantId, async (tx) => {
      await assertActive(tx, tenantId);
      const user = await tx.user.findUnique({
        where: { id: userId, tenantId },
        select: { status: true, role: true },
      });
      if (user?.status !== "ACTIVE" || user.role !== role) {
        throw new UnauthorizedException("Session is no longer valid");
      }
    });
    return true;
  }
}
