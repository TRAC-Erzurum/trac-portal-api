import { sessionStreak } from './streak.util';

const sessions = (pattern: string) =>
  [...pattern].map((c, i) => ({
    date: `2026-01-0${i + 1}`,
    attended: c === 'x',
  }));

describe('sessionStreak', () => {
  it('breaks on any missed session of the plan', () => {
    expect(sessionStreak(sessions('xxx-xx'))).toEqual({
      current: 2,
      longest: 3,
      longestFrom: '2026-01-01',
      longestTo: '2026-01-03',
    });
  });

  it('has no current run after a missed latest session', () => {
    expect(sessionStreak(sessions('xx-')).current).toBe(0);
  });
});
