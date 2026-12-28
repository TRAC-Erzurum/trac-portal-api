import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { toTrimmedOrNull } from './transforms';

export class UpdateAprsDeviceDto {
  @IsOptional()
  @Transform(toTrimmedOrNull)
  @IsString()
  @MaxLength(100)
  label?: string | null;

  @IsOptional()
  @IsUUID()
  equipmentId?: string | null;
}
