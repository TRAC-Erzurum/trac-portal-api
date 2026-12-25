import { IsNumber, IsOptional, IsString } from 'class-validator';
import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

export class CreateOperatorDto {
  @IsString()
  callSign: string;

  @IsOptional()
  @IsString()
  prefix?: string;

  @IsOptional()
  @IsString()
  suffix?: string;

  @IsOptional()
  @IsString()
  gridSquare?: string;

  @IsCoordinate()
  latitude?: number | null;

  @IsCoordinate()
  longitude?: number | null;

  @IsOptional()
  @IsString()
  district?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsNumber()
  dmrId?: number | null;
}
