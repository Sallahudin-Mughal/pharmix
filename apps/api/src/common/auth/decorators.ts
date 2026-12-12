import { SetMetadata } from "@nestjs/common";

export const IS_PUBLIC_KEY = "pharmix:public";
export const PERMISSIONS_KEY = "pharmix:permissions";

/** Routes that must work without an access token (login, signup, health, ...). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/**
 * Requires every listed permission (from `permission-catalog.ts`). Owners get
 * the full matrix, so "owner sees everything" is data, not a special case in
 * each controller.
 */
export const RequirePermissions = (...permissions: string[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
