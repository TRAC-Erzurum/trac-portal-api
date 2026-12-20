import {
  IsISO8601,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class UpdateLogbookEntryDto {
  @IsOptional()
  @IsString()
  counterpartCallSign?: string;

  @IsOptional()
  @IsISO8601()
  qsoAt?: string;

  @IsOptional()
  @IsString()
  mode?: string;

  @IsOptional()
  @IsString()
  band?: string | null;

  @IsOptional()
  @IsNumber()
  frequencyMhz?: number | null;

  @IsOptional()
  @IsString()
  submode?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  rstSent?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(10)
  rstRcvd?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  comment?: string | null;
}
