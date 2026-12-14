import { IsNumber, IsOptional } from 'class-validator';
import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

export class UpdateOperatorDto {
  prefix?: string;
  suffix?: string;
  gridSquare?: string;

  @IsCoordinate()
  latitude?: number | null;

  @IsCoordinate()
  longitude?: number | null;

  district?: string;
  city?: string;
  country?: string;

  @IsOptional()
  @IsNumber()
  dmrId?: number | null;
}
