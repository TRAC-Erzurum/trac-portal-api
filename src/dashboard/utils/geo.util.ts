import { maidenheadCentre, Point } from '../../qth/utils/maidenhead.util';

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
