import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import {
  NET_DATE_FILTERS,
  NET_SORTS,
  NET_STATUSES,
  NetDateFilter,
  NetSort,
  NetStatus,
} from '../../net/utils/net-list.util';

export class BranchNetQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsIn(['all', ...NET_STATUSES])
  status?: 'all' | NetStatus;

  @IsOptional()
  @IsIn(['all', ...NET_DATE_FILTERS])
  dateFilter?: 'all' | NetDateFilter;

  @IsOptional()
  @IsIn(NET_SORTS)
  sort?: NetSort;

  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  @IsInt()
  @Min(1)
  limit?: number;

  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  @IsInt()
  @Min(0)
  offset?: number;
}
