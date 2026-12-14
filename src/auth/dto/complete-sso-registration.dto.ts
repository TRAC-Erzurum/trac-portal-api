import { IsString, IsNotEmpty, IsBoolean, IsOptional } from 'class-validator';
import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

export class CompleteSsoRegistrationDto {
  @IsString()
  @IsNotEmpty()
  callSign: string;

  @IsBoolean()
  @IsNotEmpty()
  privacyAccepted: boolean;

  @IsString()
  @IsOptional()
  fullName?: string;

  @IsString()
  @IsOptional()
  city?: string;

  @IsString()
  @IsOptional()
  district?: string;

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
}
