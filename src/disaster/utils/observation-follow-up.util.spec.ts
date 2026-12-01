import { ObservationType } from '../enums/observation-type.enum';
import { resolveFollowUpTarget } from './observation-follow-up.util';

/**
 * Reason for this spec: pure rule deciding which record a follow-up closes
 * or progresses; a wrong answer would close the wrong record.
 */
describe('resolveFollowUpTarget', () => {
  const parent = { id: 'building', type: ObservationType.COLLAPSED_BUILDING };
  const fire = { id: 'fire', type: ObservationType.FIRE };
  const gas = { id: 'gas', type: ObservationType.GAS_LEAK };

  it('defaults to the parent root when the root type is a valid target', () => {
    const road = { id: 'road', type: ObservationType.ROAD_BLOCKED };
    expect(
      resolveFollowUpTarget({
        followUpType: ObservationType.ROAD_OPENED,
        parent: road,
        children: [],
      }),
    ).toBe('road');
  });

  it('requires a link when the parent root is not a valid target', () => {
    expect(
      resolveFollowUpTarget({
        followUpType: ObservationType.FIRE_EXTINGUISHED,
        parent,
        children: [fire],
      }),
    ).toBeNull();
  });

  it('accepts a child the follow-up closes', () => {
    expect(
      resolveFollowUpTarget({
        followUpType: ObservationType.FIRE_EXTINGUISHED,
        parent,
        children: [fire, gas],
        followsObservationId: 'fire',
      }),
    ).toBe('fire');
  });

  it('rejects a child of another type, and a record outside the group', () => {
    expect(
      resolveFollowUpTarget({
        followUpType: ObservationType.FIRE_EXTINGUISHED,
        parent,
        children: [fire, gas],
        followsObservationId: 'gas',
      }),
    ).toBeNull();
    expect(
      resolveFollowUpTarget({
        followUpType: ObservationType.FIRE_EXTINGUISHED,
        parent,
        children: [fire],
        followsObservationId: 'elsewhere',
      }),
    ).toBeNull();
  });
});
