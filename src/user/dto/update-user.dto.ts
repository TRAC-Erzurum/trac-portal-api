import {
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

class AddressDto {
  @IsString()
  type: string;

  @IsString()
  address: string;

  @IsString()
  @IsOptional()
  qth?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  district?: string;

  @IsString()
  @IsOptional()
  country?: string;

  @IsCoordinate()
  latitude?: number | null;

  @IsCoordinate()
  longitude?: number | null;
}

class EmergencyContactDto {
  @IsString()
  name: string;

  @IsString()
  @IsOptional()
  callSign?: string;

  @IsString()
  phone: string;
}

class TrainingDto {
  @IsString()
  title: string;

  @IsString()
  @IsOptional()
  institution?: string;

  @IsNumber()
  @IsOptional()
  year?: number;
}

export class UpdateUserDto {
  @IsString()
  @IsOptional()
  fullName?: string;

  @IsString()
  @IsOptional()
  picture?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => AddressDto)
  @IsOptional()
  addresses?: AddressDto[];

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  phoneNumbers?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EmergencyContactDto)
  @IsOptional()
  emergencyContacts?: EmergencyContactDto[];

  @IsString()
  @IsOptional()
  profession?: string;

  @IsDateString()
  @IsOptional()
  birthDate?: string;

  @IsString()
  @IsOptional()
  idNumber?: string;

  @IsArray()
  @IsString({ each: true })
  @IsOptional()
  expertiseAreas?: string[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => TrainingDto)
  @IsOptional()
  trainings?: TrainingDto[];
}
