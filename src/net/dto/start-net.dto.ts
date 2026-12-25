import { IsBoolean, IsOptional } from 'class-validator';
export class StartNetDto {
  @IsOptional()
  @IsBoolean()
  addOperatorAsAttendee?: boolean;
}
