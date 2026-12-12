import { Body, Controller, Get, HttpCode, Post, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";

import { Public } from "../../common/auth/decorators";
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

@Controller("auth")
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @Post("signup")
  async signup(
    @Body() dto: SignupDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    const session = await this.auth.signup(dto, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  @Public()
  @Get("check-slug")
  async checkSlug(@Query("slug") slug = "") {
    return this.auth.checkSlug(slug);
  }

  @Public()
  @HttpCode(200)
  @Post("login")
  async login(
    @Body() dto: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    const session = await this.auth.login(dto, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  @Public()
  @HttpCode(200)
  @Post("refresh")
  async refresh(
    @Body() dto: RefreshTokenDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    const token = dto.refreshToken ?? request.cookies?.[REFRESH_COOKIE];
    const session = await this.auth.refresh(token, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  @Public()
  @HttpCode(200)
  @Post("logout")
  async logout(
    @Body() dto: RefreshTokenDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ ok: true }> {
    const token = dto.refreshToken ?? request.cookies?.[REFRESH_COOKIE];
    const result = await this.auth.logout(token, metaOf(request));
    this.clearCookies(response);
    return result;
  }

  @Public()
  @HttpCode(202)
  @Post("forgot-password")
  async forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.auth.forgotPassword(dto);
  }

  @Public()
  @HttpCode(200)
  @Post("reset-password")
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.auth.resetPassword(dto);
  }

  @Public()
  @HttpCode(200)
  @Post("accept-invite")
  async acceptInvite(
    @Body() dto: AcceptInviteDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<SessionResponse> {
    const session = await this.auth.acceptInvite(dto, metaOf(request));
    this.setCookies(response, session);
    return session;
  }

  @Get("me")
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
