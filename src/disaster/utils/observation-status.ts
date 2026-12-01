import {
  getFollowUpRelation,
  isClosingType,
  isFollowUpType,
} from '../constants/observation-lifecycle';
import { ObservationType } from '../enums/observation-type.enum';
import type { ObservationConfidenceLabel } from './observation-confidence';

export type ObservationStatus = 'OPEN' | 'CLOSED' | 'REFUTED';

export interface StatusRecord {
  id: string;
  parentObservationId: string | null;
  type: ObservationType;
  eventTime: Date;
  followsObservationId: string | null;
}

export interface LatestFollowUp {
  id: string;
  type: ObservationType;
  eventTime: Date;
}

export interface RecordStatus {
  /** Null on follow-up types. */
  status: ObservationStatus | null;
  /** Null on follow-up types. */
  closureRefuted: boolean | null;
  latestFollowUp: LatestFollowUp | null;
  /** Roots only: OPEN records in the group, root included. */
  openCount: number | null;
  /** Roots only. */
  groupStatus: ObservationStatus | null;
}

const groupKey = (record: StatusRecord): string =>
  record.parentObservationId ?? record.id;

/**
 * Follow-ups linked to `record`, within its group. An explicit link wins. A
 * legacy follow-up (closing type, no link) counts for every record in the
 * group whose type it closes and whose eventTime is earlier than its own.
 */
function linkedFollowUps(
  record: StatusRecord,
  members: readonly StatusRecord[],
): StatusRecord[] {
  return members.filter((follow) => {
    if (!isFollowUpType(follow.type) || follow.id === record.id) {
      return false;
    }
    if (follow.followsObservationId !== null) {
      return (
        follow.followsObservationId === record.id &&
        getFollowUpRelation(follow.type, record.type) !== null
      );
    }
    return (
      isClosingType(follow.type) &&
      getFollowUpRelation(follow.type, record.type) === 'CLOSING' &&
      record.eventTime.getTime() < follow.eventTime.getTime()
    );
  });
}

/**
 * Derives the open/closed/refuted state of every record of one disaster.
 * `records` must contain every record of the disaster (roots and children),
 * because a group's state depends on all of its members. Pure: the caller
 * supplies the confidence labels.
 */
export function computeObservationStatuses(
  records: readonly StatusRecord[],
  labels: ReadonlyMap<string, ObservationConfidenceLabel>,
): Map<string, RecordStatus> {
  const groups = new Map<string, StatusRecord[]>();
  for (const record of records) {
    const key = groupKey(record);
    groups.set(key, [...(groups.get(key) ?? []), record]);
  }

  const label = (id: string) => labels.get(id);
  const results = new Map<string, RecordStatus>();

  for (const record of records) {
    if (isFollowUpType(record.type)) {
      results.set(record.id, {
        status: null,
        closureRefuted: null,
        latestFollowUp: null,
        openCount: null,
        groupStatus: null,
      });
      continue;
    }

    const linked = linkedFollowUps(record, groups.get(groupKey(record)) ?? []);
    const closers = linked.filter(
      (follow) => getFollowUpRelation(follow.type, record.type) === 'CLOSING',
    );

    let status: ObservationStatus;
    if (label(record.id) === 'MISLEADING') {
      status = 'REFUTED';
    } else if (closers.some((closer) => label(closer.id) !== 'MISLEADING')) {
      status = 'CLOSED';
    } else {
      status = 'OPEN';
    }

    const closureRefuted =
      status === 'OPEN' &&
      closers.length > 0 &&
      closers.every((closer) => label(closer.id) === 'MISLEADING');

    const newest = linked
      .filter((follow) => label(follow.id) !== 'MISLEADING')
      .sort((a, b) => b.eventTime.getTime() - a.eventTime.getTime())[0];

    results.set(record.id, {
      status,
      closureRefuted,
      latestFollowUp: newest
        ? { id: newest.id, type: newest.type, eventTime: newest.eventTime }
        : null,
      openCount: null,
      groupStatus: null,
    });
  }

  for (const record of records) {
    if (record.parentObservationId !== null) {
      continue;
    }
    const members = groups.get(groupKey(record)) ?? [];
    const openCount = members.filter(
      (member) => results.get(member.id)?.status === 'OPEN',
    ).length;
    const current = results.get(record.id);
    let groupStatus: ObservationStatus;
    if (current?.status === 'REFUTED') {
      groupStatus = 'REFUTED';
    } else if (openCount > 0) {
      groupStatus = 'OPEN';
    } else {
      groupStatus = 'CLOSED';
    }
    results.set(record.id, { ...current, openCount, groupStatus });
  }

  return results;
}
