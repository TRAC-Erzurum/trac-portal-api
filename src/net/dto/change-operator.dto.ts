import { IsUUID } from 'class-validator';

export class ChangeOperatorDto {
  @IsUUID()
  operatorId: string;
}
