import { IsOptional, IsString, IsIn } from 'class-validator';
import { Transform } from 'class-transformer';
import { NET_SORTS, NetSort } from '../utils/net-list.util';

export class NetQueryDto {
  @IsString()
  @IsOptional()
  search?: string;

  @IsOptional()
  @IsIn(['all', 'active', 'pending', 'completed', 'cancelled'])
  status?: 'all' | 'active' | 'pending' | 'completed' | 'cancelled' = 'all';

  @IsOptional()
  @IsIn(['all', 'week', 'month', '3months'])
  dateFilter?: 'all' | 'week' | 'month' | '3months' = 'all';

  @IsString()
  @IsOptional()
  branchId?: string;

  @IsOptional()
  @IsIn(['selected', 'my-branches', 'all'])
  branchFilter?: 'selected' | 'my-branches' | 'all';

  @IsOptional()
  @IsIn(NET_SORTS)
  sort?: NetSort = 'newest';

  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  limit?: number = 50;

  @IsOptional()
  @Transform(({ value }) => parseInt(String(value), 10))
  offset?: number = 0;
}
