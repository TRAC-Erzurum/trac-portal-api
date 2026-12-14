import {
  IsIn,
  IsISO8601,
  IsOptional,
  IsString,
  Matches,
} from 'class-validator';
import { CallSignRequestType } from '../enums/call-sign-request.enum';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CallSignPreviewQueryDto {
  @IsIn([CallSignRequestType.RENEWAL, CallSignRequestType.HISTORICAL])
  type: CallSignRequestType;

  @IsString()
  callSign: string;

  @IsISO8601({ strict: true })
  @Matches(DATE)
  from: string;

  @IsOptional()
  @IsISO8601({ strict: true })
  @Matches(DATE)
  to?: string;
}
