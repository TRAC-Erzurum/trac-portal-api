import {
  selectBlindMatchCandidate,
  type BlindMatchCandidate,
  type BlindMatchTarget,
} from './match-selection.util';

const target: BlindMatchTarget = {
  stationPlain: 'TA1A',
  counterpartPlain: 'TA2B',
  band: '40m',
  mode: 'SSB',
  qsoAt: new Date('2026-12-17T12:00:00Z'),
};

function cand(
  overrides: Partial<BlindMatchCandidate> = {},
): BlindMatchCandidate {
  return {
    id: 'c1',
    stationPlain: 'TA2B',
    counterpartPlain: 'TA1A',
    band: '40m',
    mode: 'SSB',
    qsoAt: new Date('2026-12-17T12:10:00Z'),
    createdAt: new Date('2026-12-17T00:00:00Z'),
    ...overrides,
  };
}

describe('selectBlindMatchCandidate', () => {
  it('selects a matching candidate', () => {
    expect(selectBlindMatchCandidate(target, [cand()])?.id).toBe('c1');
  });

  it('rejects non-swapped call signs', () => {
    expect(
      selectBlindMatchCandidate(target, [
        cand({ stationPlain: 'TA1A', counterpartPlain: 'TA2B' }),
      ]),
    ).toBeNull();
  });

  it('rejects band and mode group mismatches', () => {
    expect(
      selectBlindMatchCandidate(target, [cand({ band: '80m' })]),
    ).toBeNull();
    expect(
      selectBlindMatchCandidate(target, [cand({ mode: 'FM' })]),
    ).toBeNull();
  });

  it('enforces the +/-30 minute boundary', () => {
    const at30 = new Date('2026-12-17T12:30:00Z');
    const at31 = new Date('2026-12-17T12:31:00Z');
    const before30 = new Date('2026-12-17T11:30:00Z');
    const before31 = new Date('2026-12-17T11:29:00Z');
    expect(
      selectBlindMatchCandidate(target, [cand({ qsoAt: at30 })]),
    ).not.toBeNull();
    expect(
      selectBlindMatchCandidate(target, [cand({ qsoAt: at31 })]),
    ).toBeNull();
    expect(
      selectBlindMatchCandidate(target, [cand({ qsoAt: before30 })]),
    ).not.toBeNull();
    expect(
      selectBlindMatchCandidate(target, [cand({ qsoAt: before31 })]),
    ).toBeNull();
  });

  it('chooses the closest time', () => {
    const near = cand({ id: 'near', qsoAt: new Date('2026-12-17T12:05:00Z') });
    const far = cand({ id: 'far', qsoAt: new Date('2026-12-17T12:20:00Z') });
    expect(selectBlindMatchCandidate(target, [far, near])?.id).toBe('near');
  });

  it('breaks ties on the oldest createdAt', () => {
    const older = cand({
      id: 'older',
      qsoAt: new Date('2026-12-17T12:10:00Z'),
      createdAt: new Date('2026-12-17T00:00:00Z'),
    });
    const newer = cand({
      id: 'newer',
      qsoAt: new Date('2026-12-17T12:10:00Z'),
      createdAt: new Date('2026-12-17T01:00:00Z'),
    });
    expect(selectBlindMatchCandidate(target, [newer, older])?.id).toBe('older');
  });
});
