import { Type } from 'class-transformer';
import {
  IsEnum,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { DisasterType } from '../enums/disaster-type.enum';
import { DisasterMetadata } from '../entities/disaster.entity';

class DisasterMetadataDto implements DisasterMetadata {
  @IsOptional()
  magnitude?: number;

  @IsOptional()
  @IsString()
  epicenter?: string;

  @IsOptional()
  @IsNumber()
  epicenterLat?: number;

  @IsOptional()
  @IsNumber()
  epicenterLng?: number;

  @IsOptional()
  @IsString()
  epicenterCountry?: string;

  @IsOptional()
  @IsString()
  epicenterCity?: string;

  @IsOptional()
  @IsString()
  epicenterDistrict?: string;

  @IsOptional()
  @IsString({ each: true })
  affectedCities?: string[];
}

export class UpdateDisasterDto {
  @IsString()
  @IsOptional()
  name?: string;

  @IsEnum(DisasterType)
  @IsOptional()
  type?: DisasterType;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => DisasterMetadataDto)
  metadata?: DisasterMetadataDto;
}
