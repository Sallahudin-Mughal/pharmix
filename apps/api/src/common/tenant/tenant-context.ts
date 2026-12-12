import { AsyncLocalStorage } from "node:async_hooks";
import { Injectable } from "@nestjs/common";
import type { UserRole } from "@prisma/client";

/**
 * The authenticated identity for the current request.
 *
 * Kept in AsyncLocalStorage so any service can ask "which tenant is this
 * request for?" without threading a parameter through every function. The
 * Prisma layer reads the same store before every tenant-scoped query.
 */
export interface AuthContext {
  userId: string;
  tenantId: string;
  role: UserRole;
}

@Injectable()
export class TenantContext {
  private readonly storage = new AsyncLocalStorage<AuthContext>();

  /** Runs `fn` with the given identity bound to the async context. */
  run<T>(context: AuthContext, fn: () => T): T {
    return this.storage.run(context, fn);
  }

  get(): AuthContext | undefined {
    return this.storage.getStore();
  }

  require(): AuthContext {
    const context = this.storage.getStore();
    if (!context) {
      throw new Error(
        "No tenant context. This code path must run inside TenantContext.run() or PrismaService.withTenant().",
      );
    }
    return context;
  }

  requireTenantId(): string {
    return this.require().tenantId;
  }
}
