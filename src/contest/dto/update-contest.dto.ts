import {
  IsDateString,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ContestMetric } from '../enums/contest-metric.enum';
import { ContestRecurrence } from '../enums/contest-recurrence.enum';

export class UpdateContestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  @IsOptional()
  name?: string;

  @IsString()
  @IsOptional()
  description?: string | null;

  @IsEnum(ContestMetric)
  @IsOptional()
  metric?: ContestMetric;

  @IsEnum(ContestRecurrence)
  @IsOptional()
  recurrence?: ContestRecurrence;

  @IsDateString()
  @IsOptional()
  startsAt?: string;

  @IsDateString()
  @IsOptional()
  endsAt?: string | null;

  @IsInt()
  @Min(0)
  @Max(336)
  @IsOptional()
  graceHours?: number;

  @IsInt()
  @Min(1)
  @Max(10)
  @IsOptional()
  rankCount?: number | null;

  @IsUUID()
  @IsOptional()
  rankCertificateTemplateId?: string | null;

  @IsInt()
  @Min(1)
  @IsOptional()
  thresholdValue?: number | null;

  @IsUUID()
  @IsOptional()
  thresholdCertificateTemplateId?: string | null;
}
