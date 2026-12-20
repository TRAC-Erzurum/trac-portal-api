import {
  confirmedQsoKey,
  dedupeItems,
  denseRank,
} from './contest-scoring.util';

describe('contest scoring utils', () => {
  it('dense-ranks scores without skipping ranks and drops zero', () => {
    const rows = [
      { operatorId: 'a', callSign: 'TA1A', operatorName: 'A', score: 10 },
      { operatorId: 'b', callSign: 'TA1B', operatorName: 'B', score: 10 },
      { operatorId: 'c', callSign: 'TA1C', operatorName: 'C', score: 8 },
      { operatorId: 'd', callSign: 'TA1D', operatorName: 'D', score: 7 },
      { operatorId: 'e', callSign: 'TA1E', operatorName: 'E', score: 0 },
    ];
    const ranked = denseRank(rows);
    expect(ranked.map((r) => r.rank)).toEqual([1, 1, 2, 3]);
    expect(ranked.map((r) => r.operatorId)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('keeps the first-in-time item per key and marks the rest duplicate', () => {
    const items = [
      { key: 'x|TA1A', at: new Date(Date.UTC(2026, 0, 2)), id: 'late' },
      { key: 'x|TA1A', at: new Date(Date.UTC(2026, 0, 1)), id: 'early' },
      { key: 'x|TA1B', at: new Date(Date.UTC(2026, 0, 3)), id: 'other' },
    ];
    const deduped = dedupeItems(
      items,
      (i) => i.key,
      (i) => i.at,
    );
    const byId = new Map(deduped.map((d) => [d.id, d]));
    expect(byId.get('early')?.counted).toBe(true);
    expect(byId.get('late')?.counted).toBe(false);
    expect(byId.get('late')?.reason).toBe('duplicate');
    expect(byId.get('other')?.counted).toBe(true);
  });

  it('collapses the cross-source çevrim key for CONFIRMED_QSO', () => {
    const netCounterparts = new Set(['TA9ERZ']);
    expect(
      confirmedQsoKey('op1', 'TA9ERZ', 'net', null, null, netCounterparts),
    ).toBe('op1|TA9ERZ');
    expect(
      confirmedQsoKey('op1', 'TA9ERZ', 'match', '2m', 'FM', netCounterparts),
    ).toBe('op1|TA9ERZ');
    expect(
      confirmedQsoKey('op1', 'TA1B', 'match', '2m', 'FM', netCounterparts),
    ).toBe('op1|TA1B|2m|FM');
  });
});
