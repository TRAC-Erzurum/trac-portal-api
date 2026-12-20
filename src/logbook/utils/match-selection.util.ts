export const BLIND_MATCH_WINDOW_MINUTES = 30;

export interface BlindMatchCandidate {
  id: string;
  stationPlain: string;
  counterpartPlain: string;
  band: string;
  mode: string;
  qsoAt: Date;
  createdAt: Date;
}

export interface BlindMatchTarget {
  stationPlain: string;
  counterpartPlain: string;
  band: string;
  mode: string;
  qsoAt: Date;
}

/**
 * Pure blind-match candidate selection. A candidate matches when its own call
 * sign equals the target's counterpart, the target's call sign equals the
 * candidate's counterpart, band and mode group are equal, and the times are
 * within +/-30 minutes. Closest time wins; ties break on oldest createdAt.
 * Returns null when no candidate matches.
 */
export function selectBlindMatchCandidate(
  target: BlindMatchTarget,
  candidates: BlindMatchCandidate[],
  windowMinutes: number = BLIND_MATCH_WINDOW_MINUTES,
): BlindMatchCandidate | null {
  const windowMs = windowMinutes * 60 * 1000;
  let best: BlindMatchCandidate | null = null;
  let bestDiff = Number.POSITIVE_INFINITY;

  for (const candidate of candidates) {
    if (candidate.stationPlain !== target.counterpartPlain) continue;
    if (candidate.counterpartPlain !== target.stationPlain) continue;
    if (candidate.band !== target.band) continue;
    if (candidate.mode !== target.mode) continue;
    const diff = Math.abs(candidate.qsoAt.getTime() - target.qsoAt.getTime());
    if (diff > windowMs) continue;
    if (
      diff < bestDiff ||
      (diff === bestDiff && (!best || candidate.createdAt < best.createdAt))
    ) {
      best = candidate;
      bestDiff = diff;
    }
  }

  return best;
}
