import { Transform } from 'class-transformer';
import { Matches, ValidateIf } from 'class-validator';
import { toUpperTrimmed } from './transforms';

const emptyToNull = (params: { value: unknown }) => {
  const value = toUpperTrimmed(params);
  return value === '' ? null : value;
};

export class UpdateAprsSettingsDto {
  @Transform(emptyToNull)
  @ValidateIf((dto: UpdateAprsSettingsDto) => dto.loginCallSign !== null)
  @Matches(/^[A-Z0-9]{3,6}$/)
  loginCallSign: string | null;

  @Transform(emptyToNull)
  @ValidateIf((dto: UpdateAprsSettingsDto) => dto.loginSsid !== null)
  @Matches(/^[A-Z0-9]{1,2}$/)
  loginSsid: string | null;
}
