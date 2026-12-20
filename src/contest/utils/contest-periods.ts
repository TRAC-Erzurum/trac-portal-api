import { ContestRecurrence } from '../enums/contest-recurrence.enum';

export interface ContestPeriod {
  key: string;
  start: Date;
  end: Date;
  finalizesAt: Date;
}

export type ContestPeriodStatus =
  'UPCOMING' | 'OPEN' | 'GRACE' | 'FINALIZED' | 'CANCELLED';

export interface ContestPeriodsInput {
  recurrence: ContestRecurrence;
  startsAt: Date;
  endsAt: Date | null;
  graceHours: number;
}

const HOUR_MS = 3600000;
const DAY_MS = 24 * HOUR_MS;

/** ISO week key like 2026-W51 for a UTC date. */
export function isoWeekKey(d: Date): string {
  const date = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()),
  );
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(
    ((date.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7,
  );
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`;
}

export function periodKeyFor(
  recurrence: ContestRecurrence,
  start: Date,
): string {
  if (recurrence === ContestRecurrence.ONE_TIME) return 'once';
  const d = new Date(start);
  if (recurrence === ContestRecurrence.WEEKLY) return isoWeekKey(d);
  if (recurrence === ContestRecurrence.MONTHLY) {
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  return String(d.getUTCFullYear());
}

/** Start of the period AFTER the one starting at `start` (recurring only). */
export function nextPeriodStart(
  recurrence: ContestRecurrence,
  start: Date,
): Date {
  const d = new Date(start);
  if (recurrence === ContestRecurrence.WEEKLY) {
    return new Date(d.getTime() + 7 * DAY_MS);
  }
  if (recurrence === ContestRecurrence.MONTHLY) {
    return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
  }
  return new Date(Date.UTC(d.getUTCFullYear() + 1, 0, 1));
}

/** Whether a UTC date is exactly the start of a period (recurring). */
export function isAlignedToPeriodStart(
  recurrence: ContestRecurrence,
  date: Date,
): boolean {
  const d = new Date(date);
  const zeroTime =
    d.getUTCHours() === 0 &&
    d.getUTCMinutes() === 0 &&
    d.getUTCSeconds() === 0 &&
    d.getUTCMilliseconds() === 0;
  if (!zeroTime) return false;
  if (recurrence === ContestRecurrence.WEEKLY) return d.getUTCDay() === 1;
  if (recurrence === ContestRecurrence.MONTHLY) return d.getUTCDate() === 1;
  return d.getUTCMonth() === 0 && d.getUTCDate() === 1;
}

/**
 * Every period that has started by `now` (and does not start at/after
 * `endsAt`), plus the next upcoming period if there is one.
 */
export function listPeriods(
  contest: ContestPeriodsInput,
  now: Date,
): ContestPeriod[] {
  if (contest.recurrence === ContestRecurrence.ONE_TIME) {
    const end = contest.endsAt;
    if (!end) return [];
    return [
      {
        key: 'once',
        start: contest.startsAt,
        end,
        finalizesAt: new Date(end.getTime() + contest.graceHours * HOUR_MS),
      },
    ];
  }
  const periods: ContestPeriod[] = [];
  let start = contest.startsAt;
  let guard = 0;
  while (guard++ < 10000) {
    if (contest.endsAt && start.getTime() >= contest.endsAt.getTime()) break;
    const end = nextPeriodStart(contest.recurrence, start);
    periods.push({
      key: periodKeyFor(contest.recurrence, start),
      start,
      end,
      finalizesAt: new Date(end.getTime() + contest.graceHours * HOUR_MS),
    });
    if (start.getTime() >= now.getTime()) break;
    start = end;
  }
  return periods;
}

/** Computed period status. A finalized period has a contest_results row. */
export function periodStatus(
  period: ContestPeriod,
  now: Date,
  hasResult: boolean,
  cancelled: boolean,
): ContestPeriodStatus {
  if (hasResult) return 'FINALIZED';
  if (cancelled) return 'CANCELLED';
  if (now.getTime() < period.start.getTime()) return 'UPCOMING';
  if (now.getTime() < period.end.getTime()) return 'OPEN';
  if (now.getTime() < period.finalizesAt.getTime()) return 'GRACE';
  return 'GRACE';
}

/**
 * The period to present as "current" from an ascending list: the one that
 * contains `now`; otherwise the first upcoming one; otherwise (contest over)
 * the latest one.
 */
export function pickCurrentPeriod<T extends { period: ContestPeriod }>(
  entries: T[],
  now: Date,
): T | null {
  const t = now.getTime();
  const containing = entries.find(
    (e) => e.period.start.getTime() <= t && t < e.period.end.getTime(),
  );
  if (containing) return containing;
  const upcoming = entries.find((e) => e.period.start.getTime() > t);
  if (upcoming) return upcoming;
  return entries[entries.length - 1] ?? null;
}
