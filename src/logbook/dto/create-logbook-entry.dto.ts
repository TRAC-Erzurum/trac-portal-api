import {
  IsISO8601,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class CreateLogbookEntryDto {
  @IsString()
  @IsNotEmpty()
  counterpartCallSign: string;

  /** UTC date-time (ISO 8601). */
  @IsISO8601()
  qsoAt: string;

  @IsString()
  @IsNotEmpty()
  mode: string;

  /** Optional: when omitted, the owner's call sign is used. */
  @IsOptional()
  @IsString()
  stationCallSign?: string | null;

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
