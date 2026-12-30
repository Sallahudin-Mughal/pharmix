import type { Request, Response } from "../../common/runtime";

import { ACCESS_COOKIE, REFRESH_COOKIE } from "../../common/auth/auth.types";
import { AuthService, type RequestMeta, type SessionResponse } from "./auth.service";
import { LoginDto } from "./dto/login.dto";
import {
  AcceptInviteDto,
  ForgotPasswordDto,
  RefreshTokenDto,
  ResetPasswordDto,
} from "./dto/password.dto";
import { SignupDto } from "./dto/signup.dto";

export class AuthController {
  constructor(private readonly auth: AuthService) {}

  async signup(dto: SignupDto, request: Request, response: Response): Promise<SessionResponse> {
    const session = await this.auth.signup(dto, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  async checkSlug(slug = "") {
    return this.auth.checkSlug(slug);
  }

  async login(dto: LoginDto, request: Request, response: Response): Promise<SessionResponse> {
    const session = await this.auth.login(dto, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  async refresh(
    dto: RefreshTokenDto,
    request: Request,
    response: Response,
  ): Promise<SessionResponse> {
    const token = dto.refreshToken ?? request.cookies?.[REFRESH_COOKIE];
    const session = await this.auth.refresh(token, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  async logout(dto: RefreshTokenDto, request: Request, response: Response): Promise<{ ok: true }> {
    const token = dto.refreshToken ?? request.cookies?.[REFRESH_COOKIE];
    const result = await this.auth.logout(token, metaOf(request));
    this.clearCookies(response);
    return result;
  }

  async forgotPassword(dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  async resetPassword(dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  async acceptInvite(
    dto: AcceptInviteDto,
    request: Request,
    response: Response,
  ): Promise<SessionResponse> {
    const session = await this.auth.acceptInvite(dto, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  async me() {
    return this.auth.me();
  }

  private setCookies(response: Response, session: SessionResponse): void {
    const secure = process.env.NODE_ENV === "production";

    response.cookie(ACCESS_COOKIE, session.accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/",
      maxAge: session.accessExpiresIn * 1000,
    });

    response.cookie(REFRESH_COOKIE, session.refreshToken, {
      httpOnly: true,
      sameSite: "lax",
      secure,
      path: "/api/v1/auth",
      maxAge: session.refreshExpiresIn * 1000,
    });
  }

  private clearCookies(response: Response): void {
    const secure = process.env.NODE_ENV === "production";
    response.clearCookie(ACCESS_COOKIE, { path: "/", sameSite: "lax", secure });
    response.clearCookie(REFRESH_COOKIE, {
      path: "/api/v1/auth",
      sameSite: "lax",
      secure,
    });
  }
}

function metaOf(request: Request): RequestMeta {
  const userAgent = request.headers["user-agent"];
  return {
    ip: request.ip,
    userAgent: typeof userAgent === "string" ? userAgent.slice(0, 400) : undefined,
  };
}
