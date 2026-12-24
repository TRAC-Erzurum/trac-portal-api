import { findProvince } from '../../qth/utils/location.util';
import { normalizeLocationKey } from '../../net/utils/attendee-import.util';
import { periodCovers } from '../../operator/utils/call-sign-period.util';

export interface Place {
  country: string | null;
  province: string | null;
}

/**
 * Country and Turkish province of a stored country/city pair. A city without a
 * country is Türkiye (the write rule of `normalizeLocation`).
 */
export function derivePlace(
  country: string | null | undefined,
  city: string | null | undefined,
): Place {
  const name = country?.trim() || (city?.trim() ? 'Türkiye' : null);
  if (!name || normalizeLocationKey(name) !== normalizeLocationKey('Türkiye')) {
    return { country: name, province: null };
  }
  const province = city ? findProvince(city) : undefined;
  return { country: name, province: province?.name ?? null };
}

export interface CounterpartPeriod<T> {
  validFrom: string | null;
  validTo: string | null;
  operator: T;
}

/**
 * D150: the holder of a plain call sign. Operators holding it now come first,
 * then periods covering the QSO day; an operator with a user is preferred.
 * Never guesses from the call sign itself.
 */
export function pickCounterpart<T extends { user?: unknown }>(
  current: T[],
  periods: CounterpartPeriod<T>[],
  date: string,
): T | null {
  const candidates = current.length
    ? current
    : periods.filter((p) => periodCovers(p, date)).map((p) => p.operator);
  return candidates.find((o) => o.user) ?? candidates[0] ?? null;
}
