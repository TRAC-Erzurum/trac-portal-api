import {
  IsBooleanString,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
} from 'class-validator';
import { PaginationWithoutSortDto } from '../../shared/dto/facet.dto';
import { CommunicationChannelType } from '../enums/communication-channel-type.enum';

export class CommunicationChannelQueryDto extends PaginationWithoutSortDto {
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @IsOptional()
  @IsIn(['type', 'name', 'city'])
  sort?: 'type' | 'name' | 'city' = 'type';

  @IsOptional()
  @IsIn(Object.values(CommunicationChannelType))
  type?: CommunicationChannelType;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  district?: string;

  @IsOptional()
  @IsBooleanString()
  active?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsBooleanString()
  includeInactive?: string;

  @IsOptional()
  @IsBooleanString()
  hasLocation?: string;

  @IsOptional()
  @IsBooleanString()
  excludePersonal?: string;
}
