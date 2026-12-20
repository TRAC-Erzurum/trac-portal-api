import { IsDateString, IsIn, IsOptional, Max } from 'class-validator';
import { PaginationDto } from '../../shared/dto/pagination.dto';

export class LogbookQueryDto extends PaginationDto {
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
