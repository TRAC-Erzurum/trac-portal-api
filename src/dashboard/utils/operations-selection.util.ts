export type NetState = 'live' | 'today' | 'upcoming';

export interface NetCandidate {
  state: NetState;
  netId: string | null;
  schedulerId: string | null;
  branchId: string;
  name: string;
  scheduledAt: Date | null;
  startedAt: Date | null;
  managerUserId: string | null;
}

const STATE_RANK: Record<NetState, number> = {
  live: 0,
  today: 1,
  upcoming: 2,
};

/** A çevrim without a start time sorts after the timed ones. */
const soonest = (date: Date | null) =>
  date ? date.getTime() : Number.MAX_SAFE_INTEGER;

/**
 * State of a çevrim that has not ended. Null when it was planned for an earlier
 * day and never started.
 */
export function netState(
  net: { startedAt?: Date | null; scheduledAt?: Date | null },
  today: string,
  day: (date: Date) => string,
): NetState | null {
  if (net.startedAt) return 'live';
  if (!net.scheduledAt) return 'today';
  const scheduledDay = day(net.scheduledAt);
  if (scheduledDay === today) return 'today';
  return scheduledDay > today ? 'upcoming' : null;
}

/**
 * featured: live, then today, then upcoming; within a state the viewer's own
 * çevrim, then the viewer's current branch, then the soonest (live: the latest
 * start). upcoming: the next two others, live first, then by time.
 */
export function selectOperations<T extends NetCandidate>(
  candidates: readonly T[],
  viewer: { userId: string; currentBranchId: string | null },
): { featured: T | null; upcoming: T[] } {
  const mine = (c: T) => (c.managerUserId === viewer.userId ? 0 : 1);
  const current = (c: T) => (c.branchId === viewer.currentBranchId ? 0 : 1);
  const featured =
    [...candidates].sort(
      (a, b) =>
        STATE_RANK[a.state] - STATE_RANK[b.state] ||
        mine(a) - mine(b) ||
        current(a) - current(b) ||
        (a.state === 'live'
          ? b.startedAt.getTime() - a.startedAt.getTime()
          : soonest(a.scheduledAt) - soonest(b.scheduledAt)),
    )[0] ?? null;
  const upcoming = candidates
    .filter((c) => c !== featured && (c.scheduledAt || c.startedAt))
    .sort(
      (a, b) =>
        Number(a.state !== 'live') - Number(b.state !== 'live') ||
        soonest(a.scheduledAt) - soonest(b.scheduledAt),
    )
    .slice(0, 2);
  return { featured, upcoming };
}
