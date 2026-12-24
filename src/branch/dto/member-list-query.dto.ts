import { Transform } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Min } from 'class-validator';
import { BranchRole } from '../../auth/enums/role.enum';

const emptyToUndefined = ({ value }: { value: unknown }) =>
  value === '' ? undefined : value;

export class MemberListQueryDto {
  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(Object.values(BranchRole))
  role?: BranchRole;

  /** `pending` is limited to users who can approve members. */
  @IsOptional()
  @Transform(emptyToUndefined)
  @IsIn(['approved', 'pending'])
  status?: 'approved' | 'pending';

  @IsOptional()
  @IsInt()
  @Min(1)
  pageNumber?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  pageSize?: number;
}
