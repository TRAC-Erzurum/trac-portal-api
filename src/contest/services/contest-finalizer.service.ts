import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { IsNull, Repository } from 'typeorm';
import { Contest } from '../entities/contest.entity';
import { ContestResult } from '../entities/contest-result.entity';
import { ContestAward } from '../entities/contest-award.entity';
import { ContestAwardType } from '../enums/contest-award-type.enum';
import { BranchCallSign } from '../../branch/entities/branch-call-sign.entity';
import { ContestPeriod, listPeriods } from '../utils/contest-periods';
import { ContestScoringService } from './contest-scoring.service';
import {
  ActivityEvent,
  ACTIVITY_EVENT,
} from '../../activity/events/activity.events';
import {
  ActivityType,
  EntityType,
} from '../../activity/enums/activity-type.enum';

class FinalizationSkipped extends Error {}

/**
 * Freezes ended periods: once a period's grace time is over it computes the
 * standings, stores a contest_results row and issues rank/threshold awards.
 * An in-process flag keeps runs from overlapping; the unique
 * (contestId, periodKey) index makes re-runs idempotent.
 */
@Injectable()
export class ContestFinalizerService {
  private readonly logger = new Logger(ContestFinalizerService.name);
  private running = false;

  constructor(
    @InjectRepository(Contest)
    private readonly contestRepository: Repository<Contest>,
    @InjectRepository(ContestResult)
    private readonly resultRepository: Repository<ContestResult>,
    @InjectRepository(BranchCallSign)
    private readonly branchCallSignRepository: Repository<BranchCallSign>,
    private readonly scoringService: ContestScoringService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  @Cron('*/15 * * * *', { name: 'contest-finalizer' })
  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.finalizeDuePeriods();
    } catch (e) {
      this.logger.error(`Contest finalizer failed: ${(e as Error).name}`);
    } finally {
      this.running = false;
    }
  }

  private async organizerDefaultCallSign(branchId: string): Promise<string> {
    const cs = await this.branchCallSignRepository.findOne({
      where: { branchId, isDefault: true },
    });
    return cs?.callSign ?? 'TRAC';
  }

  private async finalizeDuePeriods(): Promise<void> {
    const now = new Date();
    const contests = await this.contestRepository.find({
      where: { cancelledAt: IsNull() },
    });
    const finalized = new Set(
      (
        await this.resultRepository.find({
          select: { contestId: true, periodKey: true },
        })
      ).map((r) => `${r.contestId}:${r.periodKey}`),
    );
    for (const contest of contests) {
      const due = listPeriods(contest, now).filter(
        (p) =>
          p.finalizesAt.getTime() <= now.getTime() &&
          !finalized.has(`${contest.id}:${p.key}`),
      );
      for (const period of due) {
        try {
          await this.finalizePeriod(contest, period);
        } catch (e) {
          if (e instanceof FinalizationSkipped) continue;
          this.logger.error(
            `Contest period finalization failed: contest ${contest.id}, period ${period.key}: ${(e as Error).name}`,
          );
          // Later periods are not finalized before this one.
          break;
        }
      }
    }
  }

  private async finalizePeriod(
    contest: Contest,
    period: ContestPeriod,
  ): Promise<void> {
    const { standings, breakdowns } = await this.scoringService.computeResult(
      contest,
      period,
    );
    let awardCount = 0;

    await this.contestRepository.manager.transaction(async (tx) => {
      const insertResult = await tx
        .createQueryBuilder()
        .insert()
        .into(ContestResult)
        .values({
          contestId: contest.id,
          periodKey: period.key,
          periodStart: period.start,
          periodEnd: period.end,
          finalizedAt: new Date(),
          standings,
          breakdowns,
          createdBy: 'system',
          updatedBy: [],
        })
        .orIgnore()
        .returning(['id'])
        .execute();

      const insertedRows: unknown = insertResult.raw;
      if (!Array.isArray(insertedRows) || insertedRows.length === 0) {
        throw new FinalizationSkipped();
      }

      const organizerCallSign = await this.organizerDefaultCallSign(
        contest.branchId,
      );
      const contestCode = contest.id.slice(0, 8).toUpperCase();
      const periodCode = period.key.replace(/-/g, '');
      const serialPrefix = `${organizerCallSign}-${contestCode}-${periodCode}`;

      const awards: Array<{
        operatorId: string;
        callSign: string;
        operatorName: string;
        type: ContestAwardType;
        rank: number | null;
        score: number;
        certificateTemplateId: string | null;
      }> = [];
      for (const row of standings) {
        if (contest.rankCount != null && row.rank <= contest.rankCount) {
          awards.push({
            operatorId: row.operatorId,
            callSign: row.callSign,
            operatorName: row.operatorName,
            type: ContestAwardType.RANK,
            rank: row.rank,
            score: row.score,
            certificateTemplateId: contest.rankCertificateTemplateId,
          });
        }
        if (
          contest.thresholdValue != null &&
          row.score >= contest.thresholdValue
        ) {
          awards.push({
            operatorId: row.operatorId,
            callSign: row.callSign,
            operatorName: row.operatorName,
            type: ContestAwardType.THRESHOLD,
            rank: null,
            score: row.score,
            certificateTemplateId: contest.thresholdCertificateTemplateId,
          });
        }
      }
      awards.sort((a, b) => {
        if (a.type !== b.type) return a.type === ContestAwardType.RANK ? -1 : 1;
        const ar = a.rank ?? 0;
        const br = b.rank ?? 0;
        if (ar !== br) return ar - br;
        return a.callSign.localeCompare(b.callSign);
      });

      const issuedAt = new Date();
      const awardEntities = awards.map((award, i) =>
        tx.create(ContestAward, {
          contestId: contest.id,
          periodKey: period.key,
          operatorId: award.operatorId,
          callSign: award.callSign,
          operatorName: award.operatorName,
          type: award.type,
          rank: award.rank,
          score: award.score,
          certificateTemplateId: award.certificateTemplateId,
          serial: `${serialPrefix}-${String(i + 1).padStart(4, '0')}`,
          issuedAt,
          createdBy: 'system',
          updatedBy: [],
        }),
      );
      await tx.save(ContestAward, awardEntities);
      awardCount = awardEntities.length;
    });

    this.eventEmitter.emit(
      ACTIVITY_EVENT,
      new ActivityEvent(
        ActivityType.CONTEST_PERIOD_FINALIZED,
        EntityType.CONTEST,
        contest.id,
        null,
        null,
        null,
        {
          contestId: contest.id,
          name: contest.name,
          periodKey: period.key,
          awardCount,
        },
      ),
    );
  }
}
