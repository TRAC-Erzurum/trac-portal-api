import { Transform } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
} from 'class-validator';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class ListAuditLogsQueryDto {
  @IsOptional()
  @IsUUID()
  actorUserId?: string;

  /** Repeat the parameter for several actions. */
  @IsOptional()
  @Transform(({ obj }) =>
    obj.action === undefined ? undefined : [obj.action].flat(),
  )
  @IsArray()
  @IsString({ each: true })
  action?: string[];

  /** Calendar day in Europe/Istanbul, inclusive. */
  @IsOptional()
  @Matches(DAY)
  @IsISO8601({ strict: true })
  from?: string;

  /** Calendar day in Europe/Istanbul, inclusive. */
  @IsOptional()
  @Matches(DAY)
  @IsISO8601({ strict: true })
  to?: string;

  // Read from the raw value: implicit conversion turns "false" into `true`.
  @IsOptional()
  @Transform(({ obj }) =>
    obj.success === 'true'
      ? true
      : obj.success === 'false'
        ? false
        : obj.success,
  )
  @IsBoolean()
  success?: boolean;

  @IsOptional()
  @IsString()
  cursor?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
