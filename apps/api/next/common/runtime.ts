import jwt from "jsonwebtoken";
import type { Env } from "./config/env";
import { JsonLogger } from "./logger/json.logger";

export class ConfigService {
  constructor(private readonly env: Env) {}
  get<T>(key: string, fallback: T): T;
  get<T>(key: string): T | undefined;
  get<T>(key: string, fallback?: T) {
    return ((this.env as Record<string, unknown>)[key] ?? process.env[key] ?? fallback) as
      T | undefined;
  }
  getOrThrow<T>(key: string): T {
    const v = this.get<T>(key);
    if (v === undefined) throw Error("Missing " + key);
    return v;
  }
}
export class Logger extends JsonLogger {
  static error(message: string, context: string) {
    new JsonLogger(context).error(message);
  }
  static warn(message: string, context: string) {
    new JsonLogger(context).warn(message);
  }
}
export class JwtService {
  constructor(private readonly secret: string) {}
  async signAsync(payload: object, options: { subject: string; expiresIn: number }) {
    return jwt.sign(payload, this.secret, {
      ...options,
      algorithm: "HS256",
      issuer: "pharmix",
      audience: "pharmix-web",
    });
  }
  async verifyAsync<T>(token: string) {
    return jwt.verify(token, this.secret, {
      algorithms: ["HS256"],
      issuer: "pharmix",
      audience: "pharmix-web",
    }) as T;
  }
}
export const HttpStatus = { TOO_MANY_REQUESTS: 429 };
export class HttpException extends Error {
  constructor(
    readonly detail: string | string[],
    readonly status: number,
    code = "HttpException",
  ) {
    super(typeof detail === "string" ? detail : detail.join(", "));
    this.name = code;
  }
}
export class BadRequestException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 400, "BadRequestException");
  }
}
export class UnauthorizedException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 401, "UnauthorizedException");
  }
}
export class ForbiddenException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 403, "ForbiddenException");
  }
}
export class NotFoundException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 404, "NotFoundException");
  }
}
export class ConflictException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 409, "ConflictException");
  }
}
export class ServiceUnavailableException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 503, "ServiceUnavailableException");
  }
}
export class PayloadTooLargeException extends HttpException {
  constructor(message: string | string[]) {
    super(message, 413, "PayloadTooLargeException");
  }
}
export interface Request {
  headers: Record<string, string | undefined>;
  ip: string;
  cookies: Record<string, string>;
}
type CookieOptions = {
  path: string;
  sameSite: "lax";
  secure: boolean;
  httpOnly?: boolean;
  maxAge?: number;
};
export class Response {
  constructor(private headers: Headers) {}
  cookie(name: string, value: string, opts: CookieOptions) {
    const parts = [name + "=" + encodeURIComponent(value), "Path=" + opts.path, "SameSite=Lax"];
    if (opts.maxAge !== undefined)
      parts.push(
        "Max-Age=" + Math.floor(opts.maxAge / 1000),
        "Expires=" + new Date(opts.maxAge ? Date.now() + opts.maxAge : 0).toUTCString(),
      );
    if (opts.secure) parts.push("Secure");
    if (opts.httpOnly) parts.push("HttpOnly");
    this.headers.append("set-cookie", parts.join("; "));
  }
  clearCookie(name: string, opts: CookieOptions) {
    this.cookie(name, "", { ...opts, maxAge: 0 });
  }
}
