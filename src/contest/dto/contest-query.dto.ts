import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaginationDto } from '../../shared/dto/pagination.dto';

export class ContestQueryDto extends PaginationDto {
  @IsEnum(['active', 'upcoming', 'past'])
  @IsOptional()
  status?: 'active' | 'upcoming' | 'past';

  @IsUUID()
  @IsOptional()
  branchId?: string;
}
