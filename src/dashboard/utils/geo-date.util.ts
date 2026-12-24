import { maidenheadCentre, Point } from '../../qth/utils/maidenhead.util';

const dayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Istanbul',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Calendar day (YYYY-MM-DD) of a moment in Europe/Istanbul. */
export function istanbulDay(date: Date): string {
  return dayFormat.format(date);
}

/** Operator coordinates, else the centre of the grid square, else null. */
export function ownPoint(
  operator: {
    latitude?: number | null;
    longitude?: number | null;
    gridSquare?: string | null;
  } | null,
): Point | null {
  if (!operator) return null;
  if (operator.latitude != null && operator.longitude != null) {
    return { lat: operator.latitude, lng: operator.longitude };
  }
  return maidenheadCentre(operator.gridSquare);
}
