import { IsNumber, IsOptional, IsString, IsUUID } from 'class-validator';
export class AttendeeDto {
  @IsOptional()
  @IsString()
  callSign: string;

  @IsOptional()
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  country: string;

  @IsOptional()
  @IsString()
  city: string;

  @IsOptional()
  @IsString()
  district: string;

  @IsOptional()
  @IsNumber()
  readability: number;

  @IsOptional()
  @IsNumber()
  signalStrength: number;

  @IsOptional()
  @IsUUID()
  operatorId: string;
}
