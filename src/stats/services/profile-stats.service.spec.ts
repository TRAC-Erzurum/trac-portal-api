import { ProfileStatsService } from './profile-stats.service';

describe('ProfileStatsService', () => {
  it('reads and returns no logbook data for a non-owner (D145)', async () => {
    const empty = { find: async () => [], count: async () => 0 };
    const logbook = jest.fn();
    const service = new ProfileStatsService(
      {
        findOne: async () => ({ id: 'op', user: { id: 'owner' } }),
      } as never,
      empty as never,
      empty as never,
      empty as never,
      empty as never,
      { find: logbook } as never,
      { findItems: logbook } as never,
      { listOperatorAwards: async () => [] } as never,
      { resolve: logbook } as never,
      { getGoals: logbook } as never,
    );

    const stats = await service.getProfileStats('op', { id: 'someone-else' });

    expect(logbook).not.toHaveBeenCalled();
    expect(stats.isOwn).toBe(false);
    for (const key of ['goals', 'qsoProvinces', 'pendingQsoCount']) {
      expect(stats).not.toHaveProperty(key);
    }
    expect(stats.records).not.toHaveProperty('qso');
    expect(stats.records).not.toHaveProperty('farthestQso');
  });
});
