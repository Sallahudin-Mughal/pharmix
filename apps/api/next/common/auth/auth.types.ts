import type { Request } from "../runtime";
import type { UserRole } from "@prisma/client";

import type { AuthContext } from "../tenant/tenant-context";

export interface AuthenticatedRequest extends Request {
  auth?: AuthContext;
}

/** Claims carried by the short-lived access token. */
export interface AccessTokenPayload {
  sub: string;
  tid: string;
  role: UserRole;
  typ: "access";
  iat?: number;
  exp?: number;
}

export const ACCESS_COOKIE = "pharmix_access";
export const REFRESH_COOKIE = "pharmix_refresh";
