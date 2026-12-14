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
  /** The person's ended periods (any call sign), checked for historical overlap. */
  ownHistorical?: CallSignPeriodRange[];
}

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
    if (overlapsBeyondTouch(newRange, other)) {
      return 'error.callSignPeriodOverlap';
    }
  }
  return null;
}

/**
 * True when two periods overlap other than by touching. Touching means one
 * range's `validTo` equals the other's `validFrom`: then the shared day is
 * that single day, and it is allowed. Any other overlap, including a one-day
 * range inside another range, is not.
 */
export function overlapsBeyondTouch(
  a: CallSignPeriodRange,
  b: CallSignPeriodRange,
): boolean {
  if (!periodsOverlap(a, b)) return false;
  const touching =
    (a.validTo !== null && a.validTo === b.validFrom) ||
    (b.validTo !== null && b.validTo === a.validFrom);
  return !touching;
}

/** The calendar day after `YYYY-MM-DD`. */
export function dayAfter(day: string): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}
