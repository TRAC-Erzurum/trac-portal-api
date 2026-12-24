/** Stored total when above 0, else end minus start; null when neither is. */
export function netDurationMinutes(net: {
  totalDurationMinutes?: number | null;
  startedAt?: Date | null;
  endedAt?: Date | null;
}): number | null {
  if (net.totalDurationMinutes > 0) return net.totalDurationMinutes;
  if (!net.startedAt || !net.endedAt) return null;
  const minutes = Math.round(
    (net.endedAt.getTime() - net.startedAt.getTime()) / 60000,
  );
  return minutes > 0 ? minutes : null;
}

/** Rounded mean of the known values; null when there are fewer than 2. */
export function roundedMean(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  if (known.length < 2) return null;
  return Math.round(known.reduce((a, b) => a + b, 0) / known.length);
}
