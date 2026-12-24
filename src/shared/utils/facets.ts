import { FacetValueDto } from '../dto/facet.dto';

export interface FacetOption {
  value: string;
  label?: string;
}

/** Build a facet from already filtered rows, retaining declared options at zero. */
export function buildFacet<T>(
  rows: readonly T[],
  getValue: (row: T) => string | null | undefined,
  options: readonly FacetOption[] = [],
): FacetValueDto[] {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const value = getValue(row);
    if (value != null && value !== '')
      counts.set(value, (counts.get(value) ?? 0) + 1);
  }

  for (const option of options) {
    if (!counts.has(option.value)) counts.set(option.value, 0);
  }

  return [...counts.entries()]
    .map(([value, count]) => {
      const label = options.find((option) => option.value === value)?.label;
      return { value, count, ...(label ? { label } : {}) };
    })
    .sort((a, b) => a.value.localeCompare(b.value));
}
