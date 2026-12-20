export interface RankedRow {
  operatorId: string;
  callSign: string;
  operatorName: string;
  score: number;
  rank: number;
}

/**
 * Dense ranking on score descending: equal scores share a rank and the next
 * rank is not skipped (1, 1, 2). Rows with score 0 are dropped. Ties are
 * ordered by call sign for display only.
 */
export function denseRank(
  rows: Array<{
    operatorId: string;
    callSign: string;
    operatorName: string;
    score: number;
  }>,
): RankedRow[] {
  const eligible = rows.filter((r) => r.score > 0);
  const sorted = [...eligible].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.callSign.localeCompare(b.callSign);
  });
  let rank = 0;
  let prevScore: number | null = null;
  return sorted.map((r) => {
    if (prevScore === null || r.score !== prevScore) {
      rank += 1;
      prevScore = r.score;
    }
    return { ...r, rank };
  });
}

export type DedupedItem<T> = T & {
  counted: boolean;
  reason: 'duplicate' | null;
};

/**
 * Duplicate filtering: sort by time, keep the first item of each key, and mark
 * the rest as ignored. Never rejects a duplicate; it only marks it.
 */
export function dedupeItems<T>(
  items: T[],
  keyOf: (item: T) => string,
  timeOf: (item: T) => Date,
): DedupedItem<T>[] {
  const sorted = [...items].sort(
    (a, b) => timeOf(a).getTime() - timeOf(b).getTime(),
  );
  const seen = new Set<string>();
  return sorted.map((item) => {
    const key = keyOf(item);
    if (seen.has(key)) {
      return { ...item, counted: false, reason: 'duplicate' as const };
    }
    seen.add(key);
    return { ...item, counted: true, reason: null };
  });
}

/**
 * CONFIRMED_QSO duplicate key. A matched QSO whose counterpart is the plain
 * station call sign of a çevrim the operator attended in the same period
 * collapses to the çevrim key, so it never counts next to that çevrim QSO.
 */
export function confirmedQsoKey(
  operatorId: string,
  counterpartPlain: string,
  source: 'net' | 'match',
  band: string | null,
  mode: string | null,
  netCounterparts: Set<string>,
): string {
  if (source === 'net' || netCounterparts.has(counterpartPlain)) {
    return `${operatorId}|${counterpartPlain}`;
  }
  return `${operatorId}|${counterpartPlain}|${band}|${mode}`;
}
