import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Response } from "express";

import { TenantContext } from "../tenant/tenant-context";
import { TokenService } from "../../modules/auth/token.service";
import { ACCESS_COOKIE, type AuthenticatedRequest } from "./auth.types";

/**
 * Resolves the access token once per request (Authorization header first, then
 * the httpOnly cookie the web app uses) and binds the tenant identity into
 * AsyncLocalStorage for the rest of the request.
 *
 * A missing or expired token is not an error here: public routes must still run.
 * `JwtAuthGuard` rejects protected routes.
 */
@Injectable()
export class AuthMiddleware implements NestMiddleware {
  constructor(
    private readonly tokens: TokenService,
    private readonly context: TenantContext,
  ) {}

  use(request: AuthenticatedRequest, _response: Response, next: NextFunction): void {
    const header = request.headers.authorization;
    const bearer = header?.startsWith("Bearer ")
      ? header.slice("Bearer ".length).trim()
      : undefined;
    const token = bearer || request.cookies?.[ACCESS_COOKIE];

    if (!token) {
      next();
      return;
    }

    void this.tokens
      .verifyAccess(token)
      .then((payload) => {
        const auth = {
          userId: payload.sub,
          tenantId: payload.tid,
          role: payload.role,
        };
        request.auth = auth;
        // Everything downstream (guards, pipes, controller, services) runs
        // inside this async context, so PrismaService.db sees the tenant.
        this.context.run(auth, () => next());
      })
      .catch(() => {
        next();
      });
  }
}
