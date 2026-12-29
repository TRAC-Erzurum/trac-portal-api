import { AprsTrackPoint } from '../dto/aprs-station-responses';

const MINUTE_MS = 60 * 1000;
export const GAP_MS = 30 * MINUTE_MS;
const BUCKET_MINUTES = [1, 2, 5, 10, 15, 30];
export const MAX_TRACK_POINTS = 5000;

interface StoredPoint {
  latitude: number;
  longitude: number;
  receivedAt: Date;
}

/**
 * `stored` is every stored point to return, oldest first. `previousAt` is the
 * time of the stored point before the first one, when the client already has it.
 */
export function buildTrack(
  stored: StoredPoint[],
  previousAt: Date | null,
  thin: boolean,
): AprsTrackPoint[] {
  let previous = previousAt?.getTime() ?? null;
  const points = stored.map(({ latitude, longitude, receivedAt }) => {
    const time = receivedAt.getTime();
    const gapBefore = previous !== null && time - previous > GAP_MS;
    previous = time;
    return { latitude, longitude, time, gapBefore };
  });

  return (thin ? thinPoints(points) : points).map(
    ({ latitude, longitude, time, gapBefore }) => ({
      latitude,
      longitude,
      at: new Date(time).toISOString(),
      gapBefore,
    }),
  );
}

/**
 * Keeps the newest point of each epoch-aligned time bucket, using the smallest
 * width that stays within the limit. A dropped point's gap moves to the kept one.
 */
function thinPoints<T extends { time: number; gapBefore: boolean }>(
  points: T[],
): T[] {
  if (points.length <= MAX_TRACK_POINTS) return points;

  let thinned = points;
  for (const minutes of BUCKET_MINUTES) {
    const width = minutes * MINUTE_MS;
    const buckets = new Map<number, T>();
    for (const point of points) {
      const key = Math.floor(point.time / width);
      const gapBefore = point.gapBefore || !!buckets.get(key)?.gapBefore;
      buckets.set(key, { ...point, gapBefore });
    }
    thinned = [...buckets.values()];
    if (thinned.length <= MAX_TRACK_POINTS) break;
  }
  return thinned;
}
