import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Raw, Repository } from 'typeorm';
import { Contest } from '../../contest/entities/contest.entity';
import { ContestMetric } from '../../contest/enums/contest-metric.enum';
import { ContestScoringService } from '../../contest/services/contest-scoring.service';
import {
  ContestPeriod,
  listPeriods,
} from '../../contest/utils/contest-periods';
import { LogbookEntry } from '../../logbook/entities/logbook-entry.entity';
import { LogbookEntryStatus } from '../../logbook/enums/logbook-entry-status.enum';
import { Net } from '../../net/entities/net.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { NetSchedulerService } from '../../net-scheduler/services/net-scheduler.service';
import { classifyNetSchedulerStatus } from '../../net-scheduler/utils/net-scheduler-status.util';
import { todayIstanbul } from '../../operator/utils/call-sign-period.util';
import { Goal } from '../types/profile-stats.types';

const MAX_GOALS = 3;
/** Upper bound of the occurrence scan (`getNextOccurrenceDates`). */
const MAX_OCCURRENCES = 400;

/** D143: the owner's open awards. */
@Injectable()
export class GoalsService {
  constructor(
    @InjectRepository(Contest)
    private readonly contestRepository: Repository<Contest>,
    @InjectRepository(LogbookEntry)
    private readonly entryRepository: Repository<LogbookEntry>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
    private readonly scoringService: ContestScoringService,
    private readonly schedulerService: NetSchedulerService,
  ) {}

  async getGoals(
    operatorId: string,
    memberBranchIds: string[],
  ): Promise<Goal[]> {
    const now = new Date();
    const contests = await this.contestRepository.find({
      where: { cancelledAt: IsNull(), thresholdValue: Not(IsNull()) },
      relations: { branch: true },
    });

    const open: { contest: Contest; period: ContestPeriod; score: number }[] =
      [];
    for (const contest of contests) {
      const period = listPeriods(contest, now).find(
        (p) => p.start <= now && now < p.end,
      );
      if (!period) continue;
      const breakdown = await this.scoringService.computeBreakdown(
        contest,
        period,
        operatorId,
      );
      const score = breakdown.filter((item) => item.counted).length;
      if (
        contest.branch.isHeadquarters ||
        memberBranchIds.includes(contest.branchId) ||
        score > 0
      ) {
        open.push({ contest, period, score });
      }
    }
    open.sort((a, b) => a.period.end.getTime() - b.period.end.getTime());

    const goals: Goal[] = [];
    for (const { contest, period, score } of open.slice(0, MAX_GOALS)) {
      const isQso =
        contest.metric === ContestMetric.CONFIRMED_QSO ||
        contest.metric === ContestMetric.UNIQUE_STATIONS;
      goals.push({
        contestId: contest.id,
        name: contest.name,
        periodKey: period.key,
        metric: contest.metric,
        score,
        threshold: contest.thresholdValue,
        endsAt: period.end.toISOString(),
        pendingQsoCount: isQso
          ? await this.countPending(operatorId, period)
          : 0,
        remainingNetCount: isQso
          ? 0
          : await this.countRemainingNets(
              contest.branch.isHeadquarters
                ? memberBranchIds
                : [contest.branchId],
              now,
              period.end,
            ),
      });
    }
    return goals;
  }

  private countPending(
    operatorId: string,
    period: ContestPeriod,
  ): Promise<number> {
    return this.entryRepository.count({
      where: {
        operatorId,
        status: LogbookEntryStatus.UNCONFIRMED,
        qsoAt: Raw((column) => `${column} >= :start AND ${column} < :end`, {
          start: period.start,
          end: period.end,
        }),
      },
    });
  }

  /**
   * Created, not yet started çevrims before the period end, plus the dates of
   * active plans that have no çevrim yet.
   */
  private async countRemainingNets(
    branchIds: string[],
    now: Date,
    end: Date,
  ): Promise<number> {
    if (branchIds.length === 0) return 0;

    let count = await this.netRepository.count({
      where: {
        branchId: In(branchIds),
        startedAt: IsNull(),
        scheduledAt: Raw((column) => `${column} > :now AND ${column} < :end`, {
          now,
          end,
        }),
      },
    });

    const today = todayIstanbul();
    const schedulers = await this.schedulerRepository.find({
      where: { branchId: In(branchIds), isActive: true },
    });
    for (const scheduler of schedulers) {
      // A one-time plan whose çevrim exists yields no further date below.
      if (classifyNetSchedulerStatus(scheduler, false, today) !== 'active') {
        continue;
      }
      const dates = await this.schedulerService.getNextOccurrenceDates(
        scheduler,
        today,
        MAX_OCCURRENCES,
      );
      const time = scheduler.scheduledTime.slice(0, 5);
      count += dates.filter(
        (date) => new Date(`${date}T${time}:00+03:00`) < end,
      ).length;
    }
    return count;
  }
}
