import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RejectCallSignRequestDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
