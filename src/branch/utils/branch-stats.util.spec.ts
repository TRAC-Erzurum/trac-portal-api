import { attendanceHeatmap, participationTrend } from './branch-stats.util';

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
});
