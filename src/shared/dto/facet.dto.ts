import { IsNumber, IsOptional, Min } from 'class-validator';

/** One selectable filter value and its matching row count. */
export interface FacetValueDto {
  value: string;
  count: number;
  /** Present for id based filters so clients can display the option directly. */
  label?: string;
}

/** Facets are keyed by the query parameter used to apply each filter. */
export type FacetsDto = Record<string, FacetValueDto[]>;

/** Pagination fields for list DTOs that define their own validated sort key. */
export class PaginationWithoutSortDto {
  @IsNumber()
  @Min(1)
  @IsOptional()
  pageNumber?: number = 1;

  @IsNumber()
  @Min(1)
  @IsOptional()
  pageSize?: number = 50;
}
