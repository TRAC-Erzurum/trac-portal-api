import { IsNumber, IsOptional } from 'class-validator';
import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

export class OperatorDto {
  fullName?: string;
  district?: string;
  city?: string;
  country?: string;
  gridSquare?: string;

  @IsCoordinate()
  latitude?: number | null;

  @IsCoordinate()
  longitude?: number | null;

  @IsOptional()
  @IsNumber()
  dmrId?: number | null;
}
