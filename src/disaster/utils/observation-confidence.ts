import type {
  DisasterConfidenceConfig,
  DisasterScoringWeights,
} from '../entities/disaster-setting.entity';
import { ObservationFeedbackType } from '../enums/observation-feedback-type.enum';

export type ObservationConfidenceLabel =
  'LIKELY_TRUE' | 'NEEDS_CONFIRMATION' | 'CONFLICTING' | 'MISLEADING';

export interface ConfidenceVote {
  type: ObservationFeedbackType;
  giverRole: string;
  updatedAt: Date;
}

export interface ConfidenceInput {
  creatorRole: string;
  eventTime: Date;
  votes: readonly ConfidenceVote[];
  now: Date;
  config: {
    scoringWeights: DisasterScoringWeights;
    confidence: DisasterConfidenceConfig;
  };
}

export interface ConfidenceResult {
  label: ObservationConfidenceLabel;
  /** (L + priorFor) / (L + A + priorFor + priorAgainst), in [0, 1]. */
  ratio: number;
  /** L + A: total decayed evidence, positive and negative. */
  evidence: number;
}

const MS_PER_HOUR = 60 * 60 * 1000;

/** Each contribution loses half its weight every `halfLifeHours`. */
export function decayFactor(
  updatedAt: Date,
  now: Date,
  halfLifeHours: number,
): number {
  const ageHours = Math.max(
    0,
    (now.getTime() - updatedAt.getTime()) / MS_PER_HOUR,
  );
  return Math.pow(0.5, ageHours / halfLifeHours);
}

/** Roles without a configured weight fall back to USER. */
function weightFor(table: Record<string, number>, role: string): number {
  return table[role] ?? table.USER ?? 0;
}

/**
 * Computes the confidence label of one record from its creator, its votes and
 * their decayed weights. Pure: the caller supplies roles, times and config.
 */
export function computeObservationConfidence(
  input: ConfidenceInput,
): ConfidenceResult {
  const { scoringWeights, confidence } = input.config;

  let positive = 0;
  let negative = 0;
  const addContribution = (weight: number, timestamp: Date): void => {
    const value =
      weight * decayFactor(timestamp, input.now, confidence.halfLifeHours);
    if (value > 0) {
      positive += value;
    } else {
      negative += -value;
    }
  };

  addContribution(
    weightFor(scoringWeights.create, input.creatorRole),
    input.eventTime,
  );
  for (const vote of input.votes) {
    const table =
      vote.type === ObservationFeedbackType.SUPPORT
        ? scoringWeights.support
        : scoringWeights.contradict;
    addContribution(weightFor(table, vote.giverRole), vote.updatedAt);
  }

  const evidence = positive + negative;
  const ratio =
    (positive + confidence.priorFor) /
    (evidence + confidence.priorFor + confidence.priorAgainst);

  let label: ObservationConfidenceLabel;
  if (evidence < confidence.minEvidence) {
    label = 'NEEDS_CONFIRMATION';
  } else if (ratio >= confidence.likelyThreshold) {
    label = 'LIKELY_TRUE';
  } else if (ratio <= confidence.misleadingThreshold) {
    label = 'MISLEADING';
  } else {
    label = 'CONFLICTING';
  }

  return { label, ratio, evidence };
}
