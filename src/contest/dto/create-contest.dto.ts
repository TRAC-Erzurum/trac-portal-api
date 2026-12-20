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

export class CreateContestDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @IsString()
  @IsOptional()
  description?: string | null;

  @IsEnum(ContestMetric)
  metric: ContestMetric;

  @IsEnum(ContestRecurrence)
  recurrence: ContestRecurrence;

  /** UTC. One-time: start. Recurring: start of the first period (must be aligned). */
  @IsDateString()
  startsAt: string;

  /** One-time: required end. Recurring: optional. */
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
