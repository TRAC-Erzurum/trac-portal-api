import { ObservationFeedbackType } from '../enums/observation-feedback-type.enum';
import {
  ConfidenceVote,
  computeObservationConfidence,
} from './observation-confidence';

// Time decay and label thresholds are non-trivial pure logic.
const config = {
  scoringWeights: {
    create: { ADMIN: 4, FIELD_OFFICER: 4, USER: 2 },
    support: { ADMIN: 3, FIELD_OFFICER: 3, USER: 1 },
    contradict: { ADMIN: -3, FIELD_OFFICER: -3, USER: -1 },
  },
  confidence: {
    halfLifeHours: 12,
    priorFor: 1,
    priorAgainst: 1,
    minEvidence: 4,
    likelyThreshold: 0.75,
    misleadingThreshold: 0.4,
  },
};

const now = new Date('2026-12-01T12:00:00Z');
const hoursAgo = (hours: number): Date =>
  new Date(now.getTime() - hours * 60 * 60 * 1000);

const contradict = (giverRole: string, updatedAt = now): ConfidenceVote => ({
  type: ObservationFeedbackType.CONTRADICT,
  giverRole,
  updatedAt,
});

describe('computeObservationConfidence', () => {
  it('labels a fresh field-officer record with no votes as LIKELY_TRUE', () => {
    const result = computeObservationConfidence({
      creatorRole: 'FIELD_OFFICER',
      eventTime: now,
      votes: [],
      now,
      config,
    });
    expect(result.label).toBe('LIKELY_TRUE');
    expect(result.ratio).toBeCloseTo(5 / 6);
  });

  it('labels a fresh plain-user record with no votes as NEEDS_CONFIRMATION', () => {
    const result = computeObservationConfidence({
      creatorRole: 'USER',
      eventTime: now,
      votes: [],
      now,
      config,
    });
    expect(result.label).toBe('NEEDS_CONFIRMATION');
  });

  it('labels one field-officer contradiction as CONFLICTING', () => {
    const result = computeObservationConfidence({
      creatorRole: 'FIELD_OFFICER',
      eventTime: now,
      votes: [contradict('FIELD_OFFICER')],
      now,
      config,
    });
    expect(result.label).toBe('CONFLICTING');
    expect(result.ratio).toBeCloseTo(5 / 9);
  });

  it('labels three field-officer contradictions as MISLEADING', () => {
    const result = computeObservationConfidence({
      creatorRole: 'FIELD_OFFICER',
      eventTime: now,
      votes: [
        contradict('FIELD_OFFICER'),
        contradict('FIELD_OFFICER'),
        contradict('FIELD_OFFICER'),
      ],
      now,
      config,
    });
    expect(result.label).toBe('MISLEADING');
    expect(result.ratio).toBeCloseTo(5 / 15);
  });

  it('falls back to NEEDS_CONFIRMATION when every contribution is 48 hours old', () => {
    const old = hoursAgo(48);
    const result = computeObservationConfidence({
      creatorRole: 'FIELD_OFFICER',
      eventTime: old,
      votes: [],
      now,
      config,
    });
    expect(result.label).toBe('NEEDS_CONFIRMATION');
    expect(result.evidence).toBeCloseTo(4 / 16);
  });

  it('weights an unknown role as USER', () => {
    const result = computeObservationConfidence({
      creatorRole: 'GUEST',
      eventTime: now,
      votes: [],
      now,
      config,
    });
    expect(result.evidence).toBe(2);
    expect(result.label).toBe('NEEDS_CONFIRMATION');
  });
});
