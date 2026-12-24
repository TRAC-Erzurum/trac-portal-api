import { derivePlace, pickCounterpart } from './qso-location.util';

describe('QSO location (D150)', () => {
  it.each([
    [null, 'erzurum', 'Türkiye', 'Erzurum'],
    ['Türkiye', null, 'Türkiye', null],
    ['Almanya', 'Erzurum', 'Almanya', null],
    ['Türkiye', 'Atlantis', 'Türkiye', null],
    [null, null, null, null],
  ])('derives %p / %p', (country, city, expectedCountry, province) => {
    expect(derivePlace(country, city)).toEqual({
      country: expectedCountry,
      province,
    });
  });

  it('takes the current holder, else the period covering the day', () => {
    const unlinked = { id: 'a', user: null };
    const linked = { id: 'b', user: {} };
    const old = { id: 'c', user: null };
    const periods = [{ validFrom: null, validTo: '2020-12-31', operator: old }];
    expect(pickCounterpart([unlinked, linked], periods, '2020-01-01')).toBe(
      linked,
    );
    expect(pickCounterpart([], periods, '2020-12-31')).toBe(old);
    expect(pickCounterpart([], periods, '2021-01-01')).toBeNull();
  });
});
