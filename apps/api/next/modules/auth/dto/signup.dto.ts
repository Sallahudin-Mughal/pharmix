import { BusinessType } from "@prisma/client";
import { Transform } from "class-transformer";
import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from "class-validator";

import { SLUG_PATTERN, normalizeEmail, normalizeSlug } from "../slug";

export class SignupDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  businessName!: string;

  @Transform(({ value }) => normalizeSlug(typeof value === "string" ? value : ""))
  @IsString()
  @Matches(SLUG_PATTERN, {
    message: "Pharmacy code must be 3–32 lowercase letters, numbers or hyphens",
  })
  @IsOptional()
  slug?: string;

  @IsString()
  @MinLength(2)
  @MaxLength(160)
  fullName!: string;

  @Transform(({ value }) => normalizeEmail(typeof value === "string" ? value : ""))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @IsOptional()
  @IsEnum(BusinessType)
  businessType?: BusinessType;

  @IsOptional()
  @IsBoolean()
  fbrIntegrationRequired?: boolean;
}
