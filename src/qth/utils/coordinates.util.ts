import { BadRequestException } from '@nestjs/common';
import { toMaidenhead } from './maidenhead.util';

export interface CoordinateInput {
  latitude?: number | null;
  longitude?: number | null;
}

function isInRange(value: unknown, limit: number): boolean {
  return typeof value === 'number' && Math.abs(value) <= limit;
}

/**
 * Latitude and longitude are given together or not at all.
 * Returns true for a valid point, false when both are null or absent.
 */
export function hasCoordinates({
  latitude,
  longitude,
}: CoordinateInput): boolean {
  if (latitude === undefined && longitude === undefined) return false;
  if (latitude === null && longitude === null) return false;
  if (!isInRange(latitude, 90) || !isInRange(longitude, 180)) {
    throw new BadRequestException('error.invalidLocation');
  }
  return true;
}

/**
 * The location columns an operator write must set:
 * - a point: the point and its 6-character locator;
 * - both null, or a locator alone: no point, and the locator that was sent;
 * - nothing sent: nothing changes.
 */
export function resolveOperatorCoordinates(
  input: CoordinateInput & { gridSquare?: string | null },
): {
  latitude?: number | null;
  longitude?: number | null;
  gridSquare?: string | null;
} {
  const { latitude, longitude, gridSquare } = input;
  if (hasCoordinates(input)) {
    return {
      latitude,
      longitude,
      gridSquare: toMaidenhead(latitude, longitude, 6),
    };
  }
  if (latitude === undefined && gridSquare === undefined) return {};
  return {
    latitude: null,
    longitude: null,
    gridSquare: (gridSquare ?? '').trim().toUpperCase() || null,
  };
}
