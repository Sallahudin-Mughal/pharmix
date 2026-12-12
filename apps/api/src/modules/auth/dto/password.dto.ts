import { IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";
import { Transform } from "class-transformer";

import { SLUG_PATTERN, normalizeEmail, normalizeSlug } from "../slug";

export class ForgotPasswordDto {
  @Transform(({ value }) => normalizeSlug(typeof value === "string" ? value : ""))
  @IsString()
  @Matches(SLUG_PATTERN, {
    message: "Pharmacy code must be 3–32 lowercase letters, numbers or hyphens",
  })
  slug!: string;

  @Transform(({ value }) => normalizeEmail(typeof value === "string" ? value : ""))
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetPasswordDto {
  @IsString()
  @MaxLength(200)
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;
}

export class AcceptInviteDto {
  @IsString()
  @MaxLength(200)
  token!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName?: string;
}

export class RefreshTokenDto {
  @IsOptional()
  @IsString()
  @MaxLength(200)
  refreshToken?: string;
}
