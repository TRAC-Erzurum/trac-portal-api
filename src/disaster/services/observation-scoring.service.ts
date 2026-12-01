import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { GlobalRole } from '../../auth/enums/role.enum';
import { User } from '../../user/entities/user.entity';
import { DisasterMembership } from '../entities/disaster-membership.entity';
import {
  DisasterSetting,
  DisasterSettingConfig,
} from '../entities/disaster-setting.entity';
import { Observation } from '../entities/observation.entity';
import { ObservationFeedback } from '../entities/observation-feedback.entity';
import { ObservationSeverity } from '../enums/observation-severity.enum';
import { ObservationFeedbackType } from '../enums/observation-feedback-type.enum';
import { DisasterMembershipStatus } from '../enums/membership-status.enum';
import {
  computeObservationConfidence,
  ConfidenceResult,
  ConfidenceVote,
} from '../utils/observation-confidence';
import { DisasterMembershipService } from './disaster-membership.service';

/** The fields of an observation that confidence evaluation needs. */
export type ConfidenceSubject = Pick<
  Observation,
  'id' | 'disasterId' | 'createdByUserId' | 'eventTime'
>;

@Injectable()
export class ObservationScoringService {
  private configCache: DisasterSetting['config'] | null = null;

  constructor(
    @InjectRepository(DisasterSetting)
    private readonly settingRepository: Repository<DisasterSetting>,
    @InjectRepository(Observation)
    private readonly observationRepository: Repository<Observation>,
    @InjectRepository(ObservationFeedback)
    private readonly feedbackRepository: Repository<ObservationFeedback>,
    @InjectRepository(DisasterMembership)
    private readonly membershipRepository: Repository<DisasterMembership>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly disasterMembershipService: DisasterMembershipService,
  ) {}

  async getConfig(): Promise<DisasterSetting['config']> {
    if (this.configCache) {
      return this.configCache;
    }
    const setting = await this.settingRepository.find({ take: 1 });
    if (!setting.length) {
      throw new Error('Disaster settings not configured');
    }
    this.configCache = setting[0].config;
    return this.configCache;
  }

  clearConfigCache(): void {
    this.configCache = null;
  }

  private severityRank(severity: ObservationSeverity | null): number {
    switch (severity) {
      case ObservationSeverity.LOW:
        return 1;
      case ObservationSeverity.MEDIUM:
        return 2;
      case ObservationSeverity.HIGH:
        return 3;
      case ObservationSeverity.CRITICAL:
        return 4;
      default:
        return 0;
    }
  }

  /**
   * Ranking uses the decayed confidence ratio (0..1) instead of the stored
   * confidenceScore, so the order follows the same roles and decay as the label.
   */
  rankingScore(
    observation: Pick<Observation, 'severity' | 'eventTime' | 'updatedAt'>,
    ratio: number,
    config: DisasterSettingConfig,
    now: Date,
  ): number {
    const severity = this.severityRank(observation.severity);
    const referenceTime = observation.eventTime ?? observation.updatedAt;
    const ageHours =
      (now.getTime() - new Date(referenceTime).getTime()) / (1000 * 60 * 60);
    const recency =
      Math.pow(0.5, ageHours / config.ranking.recencyHalfLifeHours) * 10;

    return (
      config.ranking.confidenceWeight * ratio * 10 +
      config.ranking.severityWeight * severity +
      recency
    );
  }

  /**
   * Evaluates the confidence of many observations with a constant number of
   * queries: votes of the involved disasters, their approved memberships, and
   * the SUPER_ADMIN users. Roles are resolved as in getUserDisasterRole.
   *
   * Vote age is taken from `observation_feedbacks."updatedAt"` (timestamp
   * without time zone, stored as UTC). It is converted to epoch milliseconds
   * in SQL with an explicit UTC interpretation, so the result does not depend
   * on the Node process timezone.
   */
  async evaluateConfidence(
    observations: ConfidenceSubject[],
    config: DisasterSettingConfig,
    now: Date,
  ): Promise<Map<string, ConfidenceResult>> {
    const results = new Map<string, ConfidenceResult>();
    if (observations.length === 0) {
      return results;
    }

    const disasterIds = [...new Set(observations.map((o) => o.disasterId))];
    const disasterByObservation = new Map(
      observations.map((o) => [o.id, o.disasterId]),
    );

    const [voteRows, memberships, superAdmins] = await Promise.all([
      this.feedbackRepository
        .createQueryBuilder('feedback')
        .innerJoin('feedback.observation', 'observation')
        .select('feedback.observationId', 'observationId')
        .addSelect('feedback.userId', 'userId')
        .addSelect('feedback.type', 'type')
        .addSelect(
          `EXTRACT(EPOCH FROM (feedback."updatedAt" AT TIME ZONE 'UTC')) * 1000`,
          'updatedAtMs',
        )
        .where('observation.disasterId IN (:...disasterIds)', { disasterIds })
        .getRawMany<{
          observationId: string;
          userId: string;
          type: ObservationFeedbackType;
          updatedAtMs: string;
        }>(),
      this.membershipRepository.find({
        select: { disasterId: true, userId: true, role: true },
        where: {
          disasterId: In(disasterIds),
          status: DisasterMembershipStatus.APPROVED,
        },
      }),
      this.userRepository.find({
        select: { id: true },
        where: { globalRole: GlobalRole.SUPER_ADMIN },
      }),
    ]);

    const superAdminIds = new Set(superAdmins.map((user) => user.id));
    const roleByMembership = new Map<string, string>(
      memberships.map((m) => [`${m.disasterId}:${m.userId}`, m.role]),
    );
    const roleOf = (disasterId: string, userId: string): string => {
      if (superAdminIds.has(userId)) {
        return 'ADMIN';
      }
      return roleByMembership.get(`${disasterId}:${userId}`) ?? 'USER';
    };

    const votesByObservation = new Map<string, ConfidenceVote[]>();
    for (const row of voteRows) {
      const disasterId = disasterByObservation.get(row.observationId);
      if (disasterId === undefined) {
        continue;
      }
      const votes = votesByObservation.get(row.observationId) ?? [];
      votes.push({
        type: row.type,
        giverRole: roleOf(disasterId, row.userId),
        updatedAt: new Date(Number(row.updatedAtMs)),
      });
      votesByObservation.set(row.observationId, votes);
    }

    for (const observation of observations) {
      results.set(
        observation.id,
        computeObservationConfidence({
          creatorRole: roleOf(
            observation.disasterId,
            observation.createdByUserId,
          ),
          eventTime: observation.eventTime,
          votes: votesByObservation.get(observation.id) ?? [],
          now,
          config,
        }),
      );
    }

    return results;
  }

  async recompute(observationId: string): Promise<Observation> {
    const observation = await this.observationRepository.findOne({
      where: { id: observationId },
    });
    if (!observation) {
      return null;
    }

    const config = await this.getConfig();
    const creatorRole =
      await this.disasterMembershipService.getUserDisasterRole(
        observation.disasterId,
        observation.createdByUserId,
      );

    const createWeight =
      config.scoringWeights.create[creatorRole] ??
      config.scoringWeights.create.USER ??
      0;

    const feedbacks = await this.feedbackRepository.find({
      where: { observationId },
    });

    let supportCount = 0;
    let contradictCount = 0;
    let feedbackScore = 0;

    for (const feedback of feedbacks) {
      const giverRole =
        await this.disasterMembershipService.getUserDisasterRole(
          observation.disasterId,
          feedback.userId,
        );

      if (feedback.type === ObservationFeedbackType.SUPPORT) {
        supportCount++;
        feedbackScore +=
          config.scoringWeights.support[giverRole] ??
          config.scoringWeights.support.USER ??
          0;
      } else {
        contradictCount++;
        feedbackScore +=
          config.scoringWeights.contradict[giverRole] ??
          config.scoringWeights.contradict.USER ??
          0;
      }
    }

    observation.confidenceScore = createWeight + feedbackScore;
    observation.supportCount = supportCount;
    observation.contradictCount = contradictCount;

    return this.observationRepository.save(observation);
  }
}
