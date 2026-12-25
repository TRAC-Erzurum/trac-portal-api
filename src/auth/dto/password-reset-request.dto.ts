import { IsOptional, IsString } from 'class-validator';
export class PasswordResetRequestDto {
  @IsString()
  callSign: string;

  @IsOptional()
  @IsString()
  captchaToken?: string;
}
