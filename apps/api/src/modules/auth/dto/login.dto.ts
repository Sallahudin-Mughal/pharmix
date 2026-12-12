import { Transform } from "class-transformer";
import { IsEmail, IsString, Matches, MaxLength } from "class-validator";

import { SLUG_PATTERN, normalizeEmail, normalizeSlug } from "../slug";

export class LoginDto {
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

  @IsString()
  @MaxLength(200)
  password!: string;
}
