import { Type } from "class-transformer";
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { DocumentType } from "@prisma/client";

export class AllocateDocumentNumberDto {
  @IsUUID("4")
  branchId!: string;

  @IsEnum(DocumentType)
  docType!: DocumentType;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9-]*$/, {
    message: "Prefix may only contain letters, numbers and hyphens",
  })
  prefix?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(12)
  padding?: number;
}

export class UpdateSequenceDto {
  @IsOptional()
  @IsString()
  @MaxLength(40)
  @Matches(/^[A-Za-z0-9][A-Za-z0-9-]*$/, {
    message: "Prefix may only contain letters, numbers and hyphens",
  })
  prefix?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(2)
  @Max(12)
  padding?: number;

  /** Sets the last allocated number; the next allocation continues after it. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  nextNo?: number;
}
