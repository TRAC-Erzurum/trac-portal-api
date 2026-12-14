import {
  netReferenceDate,
  periodCovers,
  periodsOverlap,
  toIstanbulDate,
} from './call-sign-period.util';

describe('call sign period dates', () => {
  it('uses the Istanbul calendar day (UTC+3)', () => {
    expect(toIstanbulDate(new Date('2026-06-10T21:30:00Z'))).toBe('2026-06-11');
    expect(toIstanbulDate(new Date('2026-06-10T20:59:00Z'))).toBe('2026-06-10');
  });

  it('falls back through startedAt, scheduledAt and createdAt', () => {
    const started = new Date('2026-06-10T10:00:00Z');
    const scheduled = new Date('2026-06-01T10:00:00Z');
    const created = new Date('2026-05-01T10:00:00Z');
    expect(
      netReferenceDate({
        startedAt: started,
        scheduledAt: scheduled,
        createdAt: created,
      }),
    ).toBe('2026-06-10');
    expect(
      netReferenceDate({
        startedAt: null,
        scheduledAt: scheduled,
        createdAt: created,
      }),
    ).toBe('2026-06-01');
    expect(
      netReferenceDate({
        startedAt: null,
        scheduledAt: null,
        createdAt: created,
      }),
    ).toBe('2026-05-01');
  });

  it('covers both boundaries inclusively and honours open ends', () => {
    const closed = { validFrom: '2020-01-10', validTo: '2020-01-20' };
    expect(periodCovers(closed, '2020-01-09')).toBe(false);
    expect(periodCovers(closed, '2020-01-10')).toBe(true);
    expect(periodCovers(closed, '2020-01-20')).toBe(true);
    expect(periodCovers(closed, '2020-01-21')).toBe(false);
    expect(
      periodCovers({ validFrom: null, validTo: '2020-01-20' }, '1999-01-01'),
    ).toBe(true);
    expect(
      periodCovers({ validFrom: '2020-01-10', validTo: null }, '2999-01-01'),
    ).toBe(true);
  });

  it('counts ranges that share one boundary day as overlapping', () => {
    const a = { validFrom: '2020-01-01', validTo: '2020-01-10' };
    expect(
      periodsOverlap(a, { validFrom: '2020-01-10', validTo: '2020-02-01' }),
    ).toBe(true);
    expect(
      periodsOverlap(a, { validFrom: '2020-01-11', validTo: '2020-02-01' }),
    ).toBe(false);
  });
});
