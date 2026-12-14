import { CallSignRequestType } from '../enums/call-sign-request.enum';
import { checkCallSignRequestDates } from './call-sign-request.util';

const today = '2026-12-14';
const ctx = {
  today,
  current: { validFrom: '2015-03-01', validTo: null },
};

describe('checkCallSignRequestDates (D10)', () => {
  const renewal = CallSignRequestType.RENEWAL;
  const historical = CallSignRequestType.HISTORICAL;

  it('refuses a date after today', () => {
    expect(
      checkCallSignRequestDates(
        renewal,
        { oldValidTo: '2026-12-01', newValidFrom: '2026-12-20' },
        ctx,
      ),
    ).toBe('error.callSignFutureDate');
  });

  it('refuses a new period that starts before the old one ends', () => {
    expect(
      checkCallSignRequestDates(
        renewal,
        { oldValidTo: '2026-06-10', newValidFrom: '2026-06-09' },
        ctx,
      ),
    ).toBe('error.callSignDateOrder');
  });

  it('allows the transition day (equal dates)', () => {
    expect(
      checkCallSignRequestDates(
        renewal,
        { oldValidTo: '2026-06-10', newValidFrom: '2026-06-10' },
        ctx,
      ),
    ).toBeNull();
  });

  it('refuses a historical end after the current period starts', () => {
    expect(
      checkCallSignRequestDates(
        historical,
        { validFrom: '2010-01-01', validTo: '2016-01-01' },
        ctx,
      ),
    ).toBe('error.callSignDateOrder');
  });

  it('allows a historical period that touches another on one day', () => {
    expect(
      checkCallSignRequestDates(
        historical,
        { validFrom: '2010-01-01', validTo: '2012-06-30' },
        {
          ...ctx,
          ownHistorical: [{ validFrom: '2012-06-30', validTo: '2014-01-01' }],
        },
      ),
    ).toBeNull();
  });

  it('refuses a one-day period inside another period', () => {
    expect(
      checkCallSignRequestDates(
        historical,
        { validFrom: '2012-01-01', validTo: '2012-01-01' },
        {
          ...ctx,
          ownHistorical: [{ validFrom: '2010-01-01', validTo: '2014-01-01' }],
        },
      ),
    ).toBe('error.callSignPeriodOverlap');
  });

  it('refuses a historical period that overlaps another by two days', () => {
    expect(
      checkCallSignRequestDates(
        historical,
        { validFrom: '2010-01-01', validTo: '2012-06-30' },
        {
          ...ctx,
          ownHistorical: [{ validFrom: '2012-06-29', validTo: '2014-01-01' }],
        },
      ),
    ).toBe('error.callSignPeriodOverlap');
  });
});
