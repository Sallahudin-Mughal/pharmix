import { IsBoolean, IsOptional, IsString, MaxLength, ValidateIf } from "class-validator";

export class UpdateTenantSettingsDto {
  @IsOptional()
  @IsBoolean()
  fbrIntegrationRequired?: boolean;

  @ValidateIf((_, value) => value !== undefined)
  @IsString()
  @MaxLength(1000)
  defaultWarrantyTerms?: string;
}
