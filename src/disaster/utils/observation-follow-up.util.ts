import { getFollowUpRelation } from '../constants/observation-lifecycle';
import { ObservationType } from '../enums/observation-type.enum';

export interface FollowUpCandidate {
  id: string;
  type: ObservationType;
}

/**
 * The record a follow-up acts on, or `null` when the link is invalid.
 *
 * - Without `followsObservationId`, the parent root is the target, but only
 *   when the follow-up closes or progresses the root's type. Otherwise a
 *   link is required.
 * - With it, the target must be the parent root or one of its children, and
 *   the follow-up must close or progress that target's type.
 */
export function resolveFollowUpTarget(input: {
  followUpType: ObservationType;
  parent: FollowUpCandidate;
  children: FollowUpCandidate[];
  followsObservationId?: string | null;
}): string | null {
  const { followUpType, parent, children, followsObservationId } = input;

  if (!followsObservationId) {
    return getFollowUpRelation(followUpType, parent.type) ? parent.id : null;
  }

  const target = [parent, ...children].find(
    (candidate) => candidate.id === followsObservationId,
  );
  if (!target) return null;
  return getFollowUpRelation(followUpType, target.type) ? target.id : null;
}
