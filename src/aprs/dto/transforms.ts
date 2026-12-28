/** Trims and upper-cases call signs and SSIDs; other values are left to the validators. */
export const toUpperTrimmed = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().toUpperCase() : value;

/** An empty name is stored as no name. */
export const toTrimmedOrNull = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() || null : value;
