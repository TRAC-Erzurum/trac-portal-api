import { istanbulParts } from '../../shared/utils/istanbul-date.util';

/** A completed çevrim of one branch. */
export interface BranchNet {
  startedAt: Date;
  attendeeCount: number;
  /** Operators who participated: attendee rows and the çevrim manager. */
  participantIds: Set<string>;
}

export function monthsBefore(now: Date, months: number): Date {
  const date = new Date(now);
  date.setUTCMonth(date.getUTCMonth() - months);
  return date;
}

function mean(values: number[]): number {
  const sum = values.reduce((a, b) => a + b, 0);
  return Math.round((sum / values.length) * 10) / 10;
}

function monthAverage(nets: BranchNet[], year: number, month: number) {
  const counts = nets
    .filter((net) => {
      const at = istanbulParts(net.startedAt);
      return at.year === year && at.month === month;
    })
    .map((net) => net.attendeeCount);
  return counts.length > 0 ? mean(counts) : null;
}

/** Last 12 Istanbul months, oldest first, and the current month a year ago. */
export function participationTrend(nets: BranchNet[], now: Date) {
  const current = istanbulParts(now);
  const trend = Array.from({ length: 12 }, (_, i) => {
    const date = new Date(Date.UTC(current.year, current.month - 12 + i, 1));
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    return { year, month, average: monthAverage(nets, year, month) };
  });
  return {
    trend,
    sameMonthLastYear: monthAverage(nets, current.year - 1, current.month),
  };
}

export function attendanceHeatmap(nets: BranchNet[], now: Date) {
  const from = monthsBefore(now, 12);
  const cells = new Map<
    string,
    { weekday: number; hour: number; counts: number[] }
  >();
  for (const net of nets) {
    if (net.startedAt < from) continue;
    const { weekday, hour } = istanbulParts(net.startedAt);
    const key = `${weekday}-${hour}`;
    if (!cells.has(key)) cells.set(key, { weekday, hour, counts: [] });
    cells.get(key).counts.push(net.attendeeCount);
  }
  return [...cells.values()]
    .sort((a, b) => a.weekday - b.weekday || a.hour - b.hour)
    .map(({ weekday, hour, counts }) => ({
      weekday,
      hour,
      netCount: counts.length,
      average: mean(counts),
    }));
}

/** Dense rank by participations, then call sign. */
export function rankParticipants(
  members: { operatorId: string; callSign: string }[],
  nets: BranchNet[],
) {
  const rows = members
    .map(({ operatorId, callSign }) => ({
      operatorId,
      callSign,
      count: nets.filter((n) => n.participantIds.has(operatorId)).length,
    }))
    .sort((a, b) => b.count - a.count || a.callSign.localeCompare(b.callSign));
  let rank = 0;
  let previous: number | null = null;
  return rows.map((row) => {
    if (row.count !== previous) rank += 1;
    previous = row.count;
    return { rank, ...row };
  });
}

/**
 * Members for more than 6 months without a participation in the last 6.
 * Never-participated first, then the longest absent.
 */
export function inactiveMembers<
  T extends { operatorId: string; memberSince: Date },
>(members: T[], nets: BranchNet[], now: Date) {
  const cutoff = monthsBefore(now, 6);
  return members
    .filter((m) => m.memberSince < cutoff)
    .map((member) => {
      const last = nets.reduce<Date | null>(
        (latest, net) =>
          net.participantIds.has(member.operatorId) &&
          (!latest || net.startedAt > latest)
            ? net.startedAt
            : latest,
        null,
      );
      return { member, last };
    })
    .filter(({ last }) => !last || last < cutoff)
    .sort((a, b) => (a.last?.getTime() ?? 0) - (b.last?.getTime() ?? 0));
}
