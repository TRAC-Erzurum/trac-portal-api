import {
  IsBoolean,
  IsIn,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
} from 'class-validator';
import { MAX_PLACE_NAME_LENGTH } from '../../qth/utils/location.util';

export class StationInputDto {
  /** "0" means the bare call sign. */
  @Matches(/^([0-9]|1[0-5])$/)
  ssid: string;

  @IsBoolean()
  isIgate: boolean;

  @IsOptional()
  @IsIn(['rx_only', 'tx_rx'])
  igateMode?: 'rx_only' | 'tx_rx';

  @IsBoolean()
  isDigipeater: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  aprsPath?: string;

  @IsNumber()
  @IsLatitude()
  latitude: number;

  @IsNumber()
  @IsLongitude()
  longitude: number;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_NAME_LENGTH)
  country?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_NAME_LENGTH)
  city?: string;

  @IsOptional()
  @IsString()
  @MaxLength(MAX_PLACE_NAME_LENGTH)
  district?: string;

  @IsOptional()
  @IsBoolean()
  publicConsent?: boolean;
}
