import { Transform, Type } from 'class-transformer';
import {
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { toTrimmedOrNull, toUpperTrimmed } from './transforms';

export class NewAprsEquipmentDto {
  @IsUUID()
  categoryId: string;

  @IsOptional()
  @Transform(toTrimmedOrNull)
  @IsString()
  @MaxLength(100)
  label?: string | null;
}

export class CreateAprsDeviceDto {
  @Transform(toUpperTrimmed)
  @Matches(/^[A-Z0-9]{1,2}$/)
  ssid: string;

  @IsOptional()
  @Transform(toTrimmedOrNull)
  @IsString()
  @MaxLength(100)
  label?: string | null;

  @IsOptional()
  @IsUUID()
  equipmentId?: string | null;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => NewAprsEquipmentDto)
  newEquipment?: NewAprsEquipmentDto | null;
}
