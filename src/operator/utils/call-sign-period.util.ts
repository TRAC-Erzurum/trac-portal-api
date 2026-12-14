/** A call sign period. Dates are `YYYY-MM-DD`; null means open at that end. */
export interface CallSignPeriodRange {
  validFrom: string | null;
  validTo: string | null;
}

const ISTANBUL_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const OPEN_START = '0000-01-01';
const OPEN_END = '9999-12-31';

/** Calendar day of an instant in Europe/Istanbul, as `YYYY-MM-DD`. */
export function toIstanbulDate(d: Date): string {
  return ISTANBUL_DAY.format(d);
}

/** Today's calendar day in Europe/Istanbul. */
export function todayIstanbul(): string {
  return toIstanbulDate(new Date());
}

/**
 * Accepts only a real `YYYY-MM-DD` day. Anything else (missing, malformed,
 * impossible) falls back to today.
 */
export function parseCallSignDate(value?: string | null): string {
  if (!value || !DATE_PATTERN.test(value)) return todayIstanbul();
  const [year, month, day] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(year, month - 1, day));
  const valid =
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day;
  return valid ? value : todayIstanbul();
}

/**
 * Reference day of a net record: startedAt, else scheduledAt, else createdAt.
 * Today when all three are missing.
 */
export function netReferenceDate(net: {
  startedAt?: Date | null;
  scheduledAt?: Date | null;
  createdAt?: Date | null;
}): string {
  const instant = net.startedAt ?? net.scheduledAt ?? net.createdAt;
  return instant ? toIstanbulDate(instant) : todayIstanbul();
}

/** Inclusive on both ends. Null start or end is open. */
export function periodCovers(
  period: CallSignPeriodRange,
  date: string,
): boolean {
  return (
    (period.validFrom === null || period.validFrom <= date) &&
    (period.validTo === null || date <= period.validTo)
  );
}

/** Inclusive overlap: two ranges that share exactly one boundary day overlap. */
export function periodsOverlap(
  a: CallSignPeriodRange,
  b: CallSignPeriodRange,
): boolean {
  const aStart = a.validFrom ?? OPEN_START;
  const aEnd = a.validTo ?? OPEN_END;
  const bStart = b.validFrom ?? OPEN_START;
  const bEnd = b.validTo ?? OPEN_END;
  return aStart <= bEnd && bStart <= aEnd;
}
