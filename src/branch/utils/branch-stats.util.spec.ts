import {
  attendanceHeatmap,
  inactiveMembers,
  participationTrend,
} from './branch-stats.util';

const net = (startedAt: string, ...participantIds: string[]) => ({
  startedAt: new Date(startedAt),
  attendeeCount: participantIds.length,
  participantIds: new Set(participantIds),
});

describe('branch stats', () => {
  const now = new Date('2026-12-24T12:00:00Z');

  it('buckets çevrims by Istanbul month, weekday and hour', () => {
    // Monday 30 November 22:00 UTC is Tuesday 1 December 01:00 in Istanbul.
    const nets = [net('2026-11-30T22:00:00Z', 'a', 'b')];
    expect(participationTrend(nets, now).trend[11]).toEqual({
      year: 2026,
      month: 12,
      average: 2,
    });
    expect(attendanceHeatmap(nets, now)).toEqual([
      { weekday: 2, hour: 1, netCount: 1, average: 2 },
    ]);
  });

  it('lists only old members absent for 6 months, never-joined first', () => {
    const old = new Date('2026-01-01T00:00:00Z');
    const members = [
      { operatorId: 'lapsed', memberSince: old },
      { operatorId: 'active', memberSince: old },
      { operatorId: 'never', memberSince: old },
      { operatorId: 'new', memberSince: new Date('2026-10-01T00:00:00Z') },
    ];
    const nets = [
      net('2026-03-01T18:00:00Z', 'lapsed'),
      net('2026-12-01T18:00:00Z', 'active'),
    ];
    expect(
      inactiveMembers(members, nets, now).map((r) => r.member.operatorId),
    ).toEqual(['never', 'lapsed']);
  });
});
