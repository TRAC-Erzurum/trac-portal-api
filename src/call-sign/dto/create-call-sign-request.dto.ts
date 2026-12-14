import {
  IsIn,
  IsISO8601,
  IsString,
  Matches,
  ValidateIf,
} from 'class-validator';
import { CallSignRequestType } from '../enums/call-sign-request.enum';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CreateCallSignRequestDto {
  @IsIn([CallSignRequestType.RENEWAL, CallSignRequestType.HISTORICAL])
  type: CallSignRequestType;

  @IsString()
  callSign: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.RENEWAL,
  )
  @IsISO8601({ strict: true })
  @Matches(DATE)
  oldValidTo?: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.RENEWAL,
  )
  @IsISO8601({ strict: true })
  @Matches(DATE)
  newValidFrom?: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.HISTORICAL,
  )
  @IsISO8601({ strict: true })
  @Matches(DATE)
  validFrom?: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.HISTORICAL,
  )
  @IsISO8601({ strict: true })
  @Matches(DATE)
  validTo?: string;
}
