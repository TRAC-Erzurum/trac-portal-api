import { IsCoordinate } from '../../qth/dto/is-coordinate.decorator';

export class CreateOperatorDto {
  callSign: string;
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
}
