import {
  CallSignPeriodRange,
  periodsOverlap,
} from '../../operator/utils/call-sign-period.util';
import { CallSignRequestType } from '../enums/call-sign-request.enum';

export interface RenewalDates {
  oldValidTo: string;
  newValidFrom: string;
}

export interface HistoricalDates {
  validFrom: string;
  validTo: string;
}

export interface DateCheckContext {
  /** Today in Europe/Istanbul, `YYYY-MM-DD`. */
  today: string;
  /** The person's current period (validTo null), or null when it has none. */
  current: CallSignPeriodRange | null;
  /** The person's ended historical periods for the same call sign or any other. */
  ownHistorical?: CallSignPeriodRange[];
}

const OPEN_START = '0000-01-01';
const OPEN_END = '9999-12-31';

/**
 * D10 date rules. Returns the error key to raise, or null when the dates are
 * acceptable. Pure: the caller supplies today and the person's periods.
 */
export function checkCallSignRequestDates(
  type: CallSignRequestType.RENEWAL | CallSignRequestType.HISTORICAL,
  dates: RenewalDates | HistoricalDates,
  ctx: DateCheckContext,
): string | null {
  if (type === CallSignRequestType.RENEWAL) {
    const r = dates as RenewalDates;
    if (r.oldValidTo > ctx.today || r.newValidFrom > ctx.today) {
      return 'error.callSignFutureDate';
    }
    if (r.newValidFrom < r.oldValidTo) {
      return 'error.callSignDateOrder';
    }
    if (ctx.current?.validFrom && r.oldValidTo < ctx.current.validFrom) {
      return 'error.callSignDateOrder';
    }
    return null;
  }

  const h = dates as HistoricalDates;
  if (h.validFrom > ctx.today || h.validTo > ctx.today) {
    return 'error.callSignFutureDate';
  }
  if (h.validFrom > h.validTo) {
    return 'error.callSignDateOrder';
  }
  if (ctx.current?.validFrom && h.validTo > ctx.current.validFrom) {
    return 'error.callSignDateOrder';
  }
  const newRange = { validFrom: h.validFrom, validTo: h.validTo };
  for (const other of ctx.ownHistorical ?? []) {
    if (sharesMoreThanOneDay(newRange, other)) {
      return 'error.callSignPeriodOverlap';
    }
  }
  return null;
}

/**
 * Touching on exactly one day (the end of one range is the start of the other)
 * is allowed for a person's historical periods. Any longer overlap is not.
 */
export function sharesMoreThanOneDay(
  a: CallSignPeriodRange,
  b: CallSignPeriodRange,
): boolean {
  if (!periodsOverlap(a, b)) return false;
  const start = [a.validFrom ?? OPEN_START, b.validFrom ?? OPEN_START]
    .sort()
    .pop();
  const end = [a.validTo ?? OPEN_END, b.validTo ?? OPEN_END].sort()[0];
  return start < end;
}
