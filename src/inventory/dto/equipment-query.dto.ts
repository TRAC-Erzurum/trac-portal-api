import {
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  ValidateIf,
} from 'class-validator';
import { PaginationWithoutSortDto } from '../../shared/dto/facet.dto';

export class EquipmentQueryDto extends PaginationWithoutSortDto {
  @IsOptional()
  @IsIn(['category', 'name', 'newest'])
  sort?: 'category' | 'name' | 'newest' = 'category';

  @IsString()
  @IsOptional()
  search?: string;

  @IsUUID()
  @IsOptional()
  categoryId?: string;

  @ValidateIf((query: EquipmentQueryDto) => query.statusId !== 'non-default')
  @IsUUID()
  @IsOptional()
  statusId?: string;
}
