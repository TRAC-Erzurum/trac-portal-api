import { ObservationType } from '../enums/observation-type.enum';
import type { ObservationConfidenceLabel } from './observation-confidence';
import { computeObservationStatuses, StatusRecord } from './observation-status';

// State derivation (closing, refuting, legacy links) is non-trivial pure logic.
const t = (minutes: number): Date =>
  new Date(Date.UTC(2026, 11, 1, 10, minutes));

const record = (
  id: string,
  type: ObservationType,
  overrides: Partial<StatusRecord> = {},
): StatusRecord => ({
  id,
  parentObservationId: null,
  type,
  eventTime: t(0),
  followsObservationId: null,
  ...overrides,
});

const labelsOf = (
  entries: Record<string, ObservationConfidenceLabel>,
): Map<string, ObservationConfidenceLabel> => new Map(Object.entries(entries));

describe('computeObservationStatuses', () => {
  it('closes a fire when a linked FIRE_EXTINGUISHED is not refuted', () => {
    const records = [
      record('fire', ObservationType.FIRE),
      record('out', ObservationType.FIRE_EXTINGUISHED, {
        parentObservationId: 'fire',
        followsObservationId: 'fire',
        eventTime: t(5),
      }),
    ];
    const result = computeObservationStatuses(
      records,
      labelsOf({ fire: 'LIKELY_TRUE', out: 'LIKELY_TRUE' }),
    );
    expect(result.get('fire')).toMatchObject({
      status: 'CLOSED',
      closureRefuted: false,
      groupStatus: 'CLOSED',
    });
    expect(result.get('out')).toMatchObject({
      status: null,
      closureRefuted: null,
      openCount: null,
    });
  });

  it('reopens the fire with closureRefuted when the closing record is MISLEADING', () => {
    const records = [
      record('fire', ObservationType.FIRE),
      record('out', ObservationType.FIRE_EXTINGUISHED, {
        parentObservationId: 'fire',
        followsObservationId: 'fire',
        eventTime: t(5),
      }),
    ];
    const result = computeObservationStatuses(
      records,
      labelsOf({ fire: 'LIKELY_TRUE', out: 'MISLEADING' }),
    );
    expect(result.get('fire')).toMatchObject({
      status: 'OPEN',
      closureRefuted: true,
      groupStatus: 'OPEN',
    });
  });

  it('marks a MISLEADING record REFUTED, not closed', () => {
    const records = [record('fire', ObservationType.FIRE)];
    const result = computeObservationStatuses(
      records,
      labelsOf({ fire: 'MISLEADING' }),
    );
    expect(result.get('fire')).toMatchObject({
      status: 'REFUTED',
      closureRefuted: false,
      groupStatus: 'REFUTED',
    });
  });

  it('gives a root groupStatus OPEN when a child is open, even if the root is closed', () => {
    const records = [
      record('building', ObservationType.COLLAPSED_BUILDING),
      record('secured', ObservationType.STRUCTURE_SECURED, {
        parentObservationId: 'building',
        followsObservationId: 'building',
        eventTime: t(5),
      }),
      record('injured', ObservationType.INJURED, {
        parentObservationId: 'building',
        eventTime: t(3),
      }),
    ];
    const result = computeObservationStatuses(
      records,
      labelsOf({
        building: 'LIKELY_TRUE',
        secured: 'LIKELY_TRUE',
        injured: 'LIKELY_TRUE',
      }),
    );
    expect(result.get('building')).toMatchObject({
      status: 'CLOSED',
      openCount: 1,
      groupStatus: 'OPEN',
    });
    expect(result.get('injured')).toMatchObject({
      status: 'OPEN',
      openCount: null,
      groupStatus: null,
    });
  });

  it('closes a legacy unlinked closing row for records earlier than it', () => {
    const records = [
      record('road', ObservationType.ROAD_BLOCKED, { eventTime: t(0) }),
      record('opened', ObservationType.ROAD_OPENED, {
        parentObservationId: 'road',
        eventTime: t(10),
      }),
    ];
    const result = computeObservationStatuses(
      records,
      labelsOf({ road: 'LIKELY_TRUE', opened: 'LIKELY_TRUE' }),
    );
    expect(result.get('road')).toMatchObject({
      status: 'CLOSED',
      latestFollowUp: { id: 'opened', type: ObservationType.ROAD_OPENED },
    });
  });

  it('ignores a legacy closing row that is older than the record', () => {
    const records = [
      record('road', ObservationType.ROAD_BLOCKED, { eventTime: t(10) }),
      record('opened', ObservationType.ROAD_OPENED, {
        parentObservationId: 'road',
        eventTime: t(0),
      }),
    ];
    const result = computeObservationStatuses(
      records,
      labelsOf({ road: 'LIKELY_TRUE', opened: 'LIKELY_TRUE' }),
    );
    expect(result.get('road')).toMatchObject({
      status: 'OPEN',
      latestFollowUp: null,
    });
  });

  it('keeps a road open on progress and reports it as the latest follow-up', () => {
    const records = [
      record('road', ObservationType.ROAD_BLOCKED),
      record('debris', ObservationType.DEBRIS_REMOVED, {
        parentObservationId: 'road',
        followsObservationId: 'road',
        eventTime: t(5),
      }),
    ];
    const result = computeObservationStatuses(
      records,
      labelsOf({ road: 'LIKELY_TRUE', debris: 'LIKELY_TRUE' }),
    );
    expect(result.get('road')).toMatchObject({
      status: 'OPEN',
      closureRefuted: false,
      latestFollowUp: { id: 'debris', type: ObservationType.DEBRIS_REMOVED },
    });
  });
});
