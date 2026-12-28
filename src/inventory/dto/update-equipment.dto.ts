import {
  IsUUID,
  IsOptional,
  IsObject,
  IsString,
  IsBoolean,
  IsArray,
  IsInt,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PropertyValueDto } from './property-value.dto';
import { StationInputDto } from './station-input.dto';

export class UpdateEquipmentDto {
  @IsUUID()
  @IsOptional()
  statusId?: string;

  @IsString()
  @MaxLength(100)
  @IsOptional()
  label?: string;

  @IsString()
  @MaxLength(1000)
  @IsOptional()
  note?: string;

  @IsBoolean()
  @IsOptional()
  isVisible?: boolean;

  @IsInt()
  @Min(1)
  @IsOptional()
  quantity?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PropertyValueDto)
  @IsOptional()
  propertyValues?: PropertyValueDto[];

  /** Omitted leaves the station as it is; null deletes it. */
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => StationInputDto)
  station?: StationInputDto | null;
}
