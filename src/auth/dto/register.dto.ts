import {
  IsString,
  IsNotEmpty,
  MinLength,
  IsEmail,
  IsOptional,
  IsArray,
  IsUUID,
  IsBoolean,
} from 'class-validator';
import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

export class RegisterDto {
  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsOptional()
  callSign?: string;

  @IsBoolean()
  @IsNotEmpty()
  privacyAccepted: boolean;

  @IsString()
  @IsNotEmpty()
  @MinLength(6)
  password: string;

  @IsOptional()
  @IsArray()
  @IsUUID('4', { each: true })
  branchIds?: string[];

  @IsString()
  @IsOptional()
  fullName?: string;

  @IsString()
  @IsOptional()
  district?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  country?: string;

  @IsString()
  @IsOptional()
  gridSquare?: string;

  @IsCoordinate()
  latitude?: number | null;

  @IsCoordinate()
  longitude?: number | null;

  @IsString()
  @IsOptional()
  captchaToken?: string;
}
