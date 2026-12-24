import { IsDateString, IsIn, IsOptional, IsString, Max } from 'class-validator';
import { PaginationWithoutSortDto } from '../../shared/dto/facet.dto';

export class LogbookQueryDto extends PaginationWithoutSortDto {
  @IsOptional()
  @IsIn(['newest', 'oldest', 'callSign'])
  sort?: 'newest' | 'oldest' | 'callSign' = 'newest';

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  band?: string;

  @IsOptional()
  @IsString()
  mode?: string;

  @IsOptional()
  @IsDateString()
  from?: string;

  @IsOptional()
  @IsDateString()
  to?: string;

  @IsOptional()
  @IsIn(['UNCONFIRMED', 'CONFIRMED', 'NET'])
  status?: 'UNCONFIRMED' | 'CONFIRMED' | 'NET';

  @IsOptional()
  @Max(100)
  pageSize?: number = 50;
}
