import { Injectable, Logger, type OnModuleInit } from "@nestjs/common";
import { UserRole } from "@prisma/client";

import { PrismaService } from "../../prisma/prisma.service";
import { ROLE_PERMISSIONS } from "./permission-catalog";

/**
 * Resolves the role → permission matrix.
 *
 * The matrix lives in Postgres (`role_permissions`) so it can be audited and
 * later customised per plan. It is tiny and changes only on deploy, so it is
 * cached in memory. If the database is unreachable at boot (local design work
 * before `pnpm db:bootstrap`), the code catalogue is used as a safe fallback.
 */
@Injectable()
export class PermissionsService implements OnModuleInit {
  private readonly logger = new Logger(PermissionsService.name);
  private readonly byRole = new Map<UserRole, Set<string>>();

  constructor(private readonly prisma: PrismaService) {
    this.apply(ROLE_PERMISSIONS);
  }

  async onModuleInit(): Promise<void> {
    try {
      const rows = await this.prisma.raw.rolePermission.findMany({
        select: { role: true, permissionCode: true },
      });
      if (rows.length === 0) return;

      const loaded = new Map<UserRole, Set<string>>();
      for (const row of rows) {
        const set = loaded.get(row.role) ?? new Set<string>();
        set.add(row.permissionCode);
        loaded.set(row.role, set);
      }

      this.byRole.clear();
      for (const [role, permissions] of loaded) this.byRole.set(role, permissions);
    } catch (error) {
      this.logger.warn(
        `Could not load role permissions — using the built-in matrix. (${(error as Error).message})`,
      );
    }
  }

  forRole(role: UserRole): string[] {
    return [...(this.byRole.get(role) ?? [])].sort();
  }

  has(role: UserRole, permission: string): boolean {
    if (role === UserRole.SUPER_ADMIN) return true;
    return this.byRole.get(role)?.has(permission) ?? false;
  }

  hasAll(role: UserRole, permissions: readonly string[]): boolean {
    return permissions.every((permission) => this.has(role, permission));
  }

  private apply(matrix: Record<UserRole, string[]>): void {
    this.byRole.clear();
    for (const [role, permissions] of Object.entries(matrix)) {
      this.byRole.set(role as UserRole, new Set(permissions));
    }
  }
}
