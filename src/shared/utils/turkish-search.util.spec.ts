import { turkishSearchCondition } from './turkish-search.util';

describe('turkishSearchCondition', () => {
  it('normalizes every column so Turkish characters match the search term', () => {
    expect(turkishSearchCondition('a.name', 'b.city')).toBe(
      '(normalize_turkish(a.name) LIKE :search OR normalize_turkish(b.city) LIKE :search)',
    );
  });
});
