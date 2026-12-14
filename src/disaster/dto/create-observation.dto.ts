import {
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { ObservationResourceKind } from '../enums/observation-resource-kind.enum';
import { ObservationSeverity } from '../enums/observation-severity.enum';
import { ObservationType } from '../enums/observation-type.enum';

export class CreateObservationDto {
  @IsOptional()
  @IsUUID()
  parentObservationId?: string;

  /** Required for closing and progress follow-ups unless the parent root is their target. */
  @IsOptional()
  @IsUUID()
  followsObservationId?: string;

  @IsEnum(ObservationType)
  type: ObservationType;

  @IsOptional()
  @IsNumber()
  lat?: number;

  @IsOptional()
  @IsNumber()
  lng?: number;

  @IsOptional()
  @IsString()
  locationLabel?: string;

  /** Required for `RESOURCE_NEED`, forbidden for every other type. */
  @IsOptional()
  @IsEnum(ObservationResourceKind)
  resourceKind?: ObservationResourceKind;

  /** Stored on roots only; children copy their parent's value. */
  @IsOptional()
  @IsString()
  country?: string;

  /** Input alias for `province` and wins over it; stored as `province`. */
  @IsOptional()
  @IsString()
  city?: string;

  /** Stored on roots only; children copy their parent's value. */
  @IsOptional()
  @IsString()
  province?: string;

  /** Stored on roots only; children copy their parent's value. */
  @IsOptional()
  @IsString()
  district?: string;

  @IsOptional()
  @IsEnum(ObservationSeverity)
  severity?: ObservationSeverity;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsDateString()
  eventTime?: string;
}
