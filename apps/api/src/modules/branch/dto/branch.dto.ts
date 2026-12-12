import { Transform } from "class-transformer";
import { IsBoolean, IsOptional, IsString, Matches, MaxLength, MinLength } from "class-validator";

import { BRANCH_CODE_PATTERN, normalizeBranchCode } from "../branch-code";

export class CreateBranchDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @Transform(({ value }) => normalizeBranchCode(typeof value === "string" ? value : ""))
  @IsString()
  @Matches(BRANCH_CODE_PATTERN, {
    message: "Branch code must be 2–8 letters/numbers and start with a letter (e.g. LHR1)",
  })
  code!: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;
}

export class UpdateBranchDto {
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @IsOptional()
  @Transform(({ value }) => normalizeBranchCode(typeof value === "string" ? value : ""))
  @IsString()
  @Matches(BRANCH_CODE_PATTERN, {
    message: "Branch code must be 2–8 letters/numbers and start with a letter (e.g. LHR1)",
  })
  code?: string;

  @IsOptional()
  @IsString()
  @MaxLength(400)
  address?: string;

  @IsOptional()
  @IsString()
  @MaxLength(32)
  phone?: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
