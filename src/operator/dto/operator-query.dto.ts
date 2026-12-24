import { IsOptional, IsString, IsIn } from 'class-validator';
import { PaginationWithoutSortDto } from '../../shared/dto/facet.dto';

export class OperatorQueryDto extends PaginationWithoutSortDto {
  @IsOptional()
  @IsIn(['relevance', 'attended', 'managed', 'callSign'])
  sort?: 'relevance' | 'attended' | 'managed' | 'callSign' = 'relevance';

  @IsString()
  @IsOptional()
  search?: string;

  @IsOptional()
  @IsIn(['all', 'registered', 'unregistered'])
  membership?: 'all' | 'registered' | 'unregistered' = 'all';

  @IsOptional()
  @IsIn([
    'all',
    'super_admin',
    'president',
    'admin',
    'member',
    'volunteer',
    'guest',
  ])
  role?:
    | 'all'
    | 'super_admin'
    | 'president'
    | 'admin'
    | 'member'
    | 'volunteer'
    | 'guest' = 'all';
}

export class OperatorSearchSortDto {
  @IsOptional()
  @IsIn(['relevance', 'attended', 'managed'])
  sort?: 'relevance' | 'attended' | 'managed' = 'relevance';
}
