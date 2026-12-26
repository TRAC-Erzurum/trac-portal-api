import { IsInt, Max, Min } from 'class-validator';

export class UpdateAuditSettingsDto {
  @IsInt()
  @Min(30)
  @Max(730)
  retentionDays: number;
}
