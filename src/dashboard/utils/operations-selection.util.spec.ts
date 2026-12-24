import {
  NetCandidate,
  netState,
  selectOperations,
} from './operations-selection.util';
import { istanbulDay } from '../../shared/utils/istanbul-date.util';

function candidate(
  name: string,
  state: NetCandidate['state'],
  at: string,
  extra: Partial<NetCandidate> = {},
): NetCandidate {
  return {
    state,
    netId: name,
    schedulerId: null,
    branchId: 'other',
    name,
    scheduledAt: new Date(at),
    startedAt: state === 'live' ? new Date(at) : null,
    managerUserId: null,
    ...extra,
  };
}

describe('dashboard çevrim selection', () => {
  const viewer = { userId: 'me', currentBranchId: 'mine' };

  it('takes the day in Europe/Istanbul and drops missed days', () => {
    const state = (at: string) =>
      netState({ scheduledAt: new Date(at) }, '2026-12-24', istanbulDay);

    expect(state('2026-12-23T21:30:00Z')).toBe('today');
    expect(state('2026-12-24T21:30:00Z')).toBe('upcoming');
    expect(state('2026-12-23T20:30:00Z')).toBeNull();
  });

  it('prefers live, then the own çevrim, the current branch and the soonest', () => {
    const later = candidate('later', 'today', '2026-12-24T19:00:00Z');
    const soon = candidate('soon', 'today', '2026-12-24T17:00:00Z');
    const current = candidate('current', 'today', '2026-12-24T20:00:00Z', {
      branchId: 'mine',
    });
    const own = candidate('own', 'today', '2026-12-24T21:00:00Z', {
      managerUserId: 'me',
    });
    const live = candidate('live', 'live', '2026-12-24T16:00:00Z');
    const pick = (list: NetCandidate[]) =>
      selectOperations(list, viewer).featured?.name;

    expect(pick([later, soon])).toBe('soon');
    expect(pick([soon, current])).toBe('current');
    expect(pick([current, own])).toBe('own');
    expect(pick([own, live])).toBe('live');
    expect(
      selectOperations([later, own, soon, live], viewer).upcoming.map(
        (c) => c.name,
      ),
    ).toEqual(['soon', 'later']);
  });
});
