import { Place } from '../../stats/utils/qso-location.util';

export interface LogbookSummary {
  thisMonth: number;
  lastMonth: number;
  pending: number;
  provinces: number;
  countries: number;
  newProvincesThisMonth: string[];
}

/** Months are UTC, as on the Logbook page (#190 D149). */
export function summarizeLogbook(
  items: { status: string; qsoAt: Date; location: Place }[],
  now: Date,
): LogbookSummary {
  const monthIndex = (d: Date) => d.getUTCFullYear() * 12 + d.getUTCMonth();
  const current = monthIndex(now);
  const countries = new Set<string>();
  const firstByProvince = new Map<string, Date>();
  for (const { location, qsoAt } of items) {
    if (!location.country) continue;
    countries.add(location.country);
    if (!location.province) continue;
    const first = firstByProvince.get(location.province);
    if (!first || qsoAt < first) {
      firstByProvince.set(location.province, qsoAt);
    }
  }
  return {
    thisMonth: items.filter((i) => monthIndex(i.qsoAt) === current).length,
    lastMonth: items.filter((i) => monthIndex(i.qsoAt) === current - 1).length,
    pending: items.filter((i) => i.status === 'UNCONFIRMED').length,
    provinces: firstByProvince.size,
    countries: countries.size,
    newProvincesThisMonth: [...firstByProvince]
      .filter(([, first]) => monthIndex(first) === current)
      .sort((a, b) => a[1].getTime() - b[1].getTime())
      .map(([province]) => province),
  };
}
