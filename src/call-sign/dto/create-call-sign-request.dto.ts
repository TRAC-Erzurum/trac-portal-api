import { IsIn, IsString, Matches, ValidateIf } from 'class-validator';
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
  @Matches(DATE)
  oldValidTo?: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.RENEWAL,
  )
  @Matches(DATE)
  newValidFrom?: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.HISTORICAL,
  )
  @Matches(DATE)
  validFrom?: string;

  @ValidateIf(
    (o: CreateCallSignRequestDto) => o.type === CallSignRequestType.HISTORICAL,
  )
  @Matches(DATE)
  validTo?: string;
}
