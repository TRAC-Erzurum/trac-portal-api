import { IsIn, IsISO8601, IsOptional } from 'class-validator';

export const APRS_TRACK_RANGE_HOURS = {
  '24h': 24,
  '7d': 7 * 24,
  '30d': 30 * 24,
  '90d': 90 * 24,
} as const;

export type AprsTrackRange = keyof typeof APRS_TRACK_RANGE_HOURS;

export class AprsTrackQueryDto {
  @IsOptional()
  @IsIn(Object.keys(APRS_TRACK_RANGE_HOURS))
  range?: AprsTrackRange;

  @IsOptional()
  @IsISO8601({ strict: true })
  since?: string;
}
