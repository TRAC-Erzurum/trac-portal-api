import { ContestRecurrence } from '../enums/contest-recurrence.enum';
import {
  isAlignedToPeriodStart,
  isoWeekKey,
  listPeriods,
  nextPeriodStart,
  periodKeyFor,
  pickCurrentPeriod,
} from './contest-periods';

describe('contest periods', () => {
  it('computes ISO week keys', () => {
    // 2026-12-14 is a Monday -> ISO 2026-W51
    expect(isoWeekKey(new Date(Date.UTC(2026, 11, 14)))).toBe('2026-W51');
    // 2027-01-01 (Friday) belongs to ISO 2026-W53
    expect(isoWeekKey(new Date(Date.UTC(2027, 0, 1)))).toBe('2026-W53');
  });

  it('computes period keys per recurrence', () => {
    expect(
      periodKeyFor(ContestRecurrence.ONE_TIME, new Date(Date.UTC(2026, 0, 1))),
    ).toBe('once');
    expect(
      periodKeyFor(ContestRecurrence.WEEKLY, new Date(Date.UTC(2026, 11, 14))),
    ).toBe('2026-W51');
    expect(
      periodKeyFor(ContestRecurrence.MONTHLY, new Date(Date.UTC(2026, 11, 1))),
    ).toBe('2026-12');
    expect(
      periodKeyFor(ContestRecurrence.YEARLY, new Date(Date.UTC(2026, 0, 1))),
    ).toBe('2026');
  });

  it('advances to the next period start across boundaries', () => {
    expect(
      nextPeriodStart(
        ContestRecurrence.WEEKLY,
        new Date(Date.UTC(2026, 11, 14)),
      ).toISOString(),
    ).toBe(new Date(Date.UTC(2026, 11, 21)).toISOString());
    expect(
      nextPeriodStart(
        ContestRecurrence.MONTHLY,
        new Date(Date.UTC(2026, 11, 1)),
      ).toISOString(),
    ).toBe(new Date(Date.UTC(2027, 0, 1)).toISOString());
    expect(
      nextPeriodStart(
        ContestRecurrence.YEARLY,
        new Date(Date.UTC(2026, 0, 1)),
      ).toISOString(),
    ).toBe(new Date(Date.UTC(2027, 0, 1)).toISOString());
  });

  it('checks period alignment (UTC boundaries)', () => {
    expect(
      isAlignedToPeriodStart(
        ContestRecurrence.WEEKLY,
        new Date(Date.UTC(2026, 11, 14)),
      ),
    ).toBe(true);
    expect(
      isAlignedToPeriodStart(
        ContestRecurrence.WEEKLY,
        new Date(Date.UTC(2026, 11, 15)),
      ),
    ).toBe(false);
    expect(
      isAlignedToPeriodStart(
        ContestRecurrence.MONTHLY,
        new Date(Date.UTC(2026, 11, 1)),
      ),
    ).toBe(true);
    expect(
      isAlignedToPeriodStart(
        ContestRecurrence.MONTHLY,
        new Date(Date.UTC(2026, 11, 2)),
      ),
    ).toBe(false);
    expect(
      isAlignedToPeriodStart(
        ContestRecurrence.YEARLY,
        new Date(Date.UTC(2026, 0, 1)),
      ),
    ).toBe(true);
    expect(
      isAlignedToPeriodStart(
        ContestRecurrence.MONTHLY,
        new Date(Date.UTC(2026, 11, 1, 1, 0, 0)),
      ),
    ).toBe(false);
  });

  it('lists started periods plus the next upcoming one', () => {
    const contest = {
      recurrence: ContestRecurrence.MONTHLY,
      startsAt: new Date(Date.UTC(2026, 0, 1)),
      endsAt: null,
      graceHours: 72,
    };
    const now = new Date(Date.UTC(2026, 1, 15));
    const periods = listPeriods(contest, now);
    expect(periods.map((p) => p.key)).toEqual([
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
    expect(periods[0].finalizesAt.getTime()).toBe(
      new Date(Date.UTC(2026, 1, 1)).getTime() + 72 * 3600000,
    );
  });

  it('stops at endsAt (no period starts at or after it)', () => {
    const contest = {
      recurrence: ContestRecurrence.MONTHLY,
      startsAt: new Date(Date.UTC(2026, 0, 1)),
      endsAt: new Date(Date.UTC(2026, 2, 1)),
      graceHours: 0,
    };
    const now = new Date(Date.UTC(2026, 3, 1));
    const periods = listPeriods(contest, now);
    expect(periods.map((p) => p.key)).toEqual(['2026-01', '2026-02']);
  });

  it('lists the single one-time period', () => {
    const contest = {
      recurrence: ContestRecurrence.ONE_TIME,
      startsAt: new Date(Date.UTC(2026, 0, 1)),
      endsAt: new Date(Date.UTC(2026, 0, 3)),
      graceHours: 24,
    };
    const periods = listPeriods(contest, new Date(Date.UTC(2026, 0, 2)));
    expect(periods).toHaveLength(1);
    expect(periods[0].key).toBe('once');
    expect(periods[0].finalizesAt.toISOString()).toBe(
      new Date(Date.UTC(2026, 0, 4)).toISOString(),
    );
  });

  describe('pickCurrentPeriod', () => {
    const monthly = (endsAt: Date | null) => ({
      recurrence: ContestRecurrence.MONTHLY,
      startsAt: new Date(Date.UTC(2026, 0, 1)),
      endsAt,
      graceHours: 0,
    });
    const entriesOf = (c: ReturnType<typeof monthly>, now: Date) =>
      listPeriods(c, now).map((period) => ({ period }));

    it('picks the period containing now, not the upcoming one', () => {
      const now = new Date(Date.UTC(2026, 1, 15));
      const picked = pickCurrentPeriod(entriesOf(monthly(null), now), now);
      expect(picked?.period.key).toBe('2026-02');
    });

    it('picks the first upcoming period before the contest starts', () => {
      const now = new Date(Date.UTC(2025, 11, 1));
      const picked = pickCurrentPeriod(entriesOf(monthly(null), now), now);
      expect(picked?.period.key).toBe('2026-01');
    });

    it('picks the latest period after the contest has ended', () => {
      const c = monthly(new Date(Date.UTC(2026, 2, 1)));
      const now = new Date(Date.UTC(2026, 5, 1));
      const picked = pickCurrentPeriod(entriesOf(c, now), now);
      expect(picked?.period.key).toBe('2026-02');
    });

    it('returns null for no periods', () => {
      expect(pickCurrentPeriod([], new Date())).toBeNull();
    });
  });
});
