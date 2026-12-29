import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  And,
  In,
  IsNull,
  LessThan,
  MoreThan,
  MoreThanOrEqual,
  Repository,
} from 'typeorm';
import { Contest } from '../entities/contest.entity';
import { ContestMetric } from '../enums/contest-metric.enum';
import { ContestPeriod, listPeriods } from '../utils/contest-periods';
import { ContestService } from './contest.service';
import { MembershipService } from '../../branch/services/membership.service';
import { LogbookEntry } from '../../logbook/entities/logbook-entry.entity';
import { LogbookEntryStatus } from '../../logbook/enums/logbook-entry-status.enum';
import { Net } from '../../net/entities/net.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { NetSchedulerService } from '../../net-scheduler/services/net-scheduler.service';
import { BranchCommunicationChannel } from '../../communication-channel/entities/branch-communication-channel.entity';
import { Operator } from '../../operator/entities/operator.entity';

const REMAINING_LIMIT = 5;

export interface RemainingNet {
  netId: string | null;
  schedulerId: string | null;
  branchId: string;
  name: string;
  scheduledAt: string;
  channel: string | null;
}

interface ChannelLink {
  createdAt: Date;
  simplexFrequency: string | null;
  communicationChannel: BranchCommunicationChannel | null;
}

/** MHz with at least three decimals; a fourth is kept only when non-zero. */
function megahertz(value: number): string {
  return `${value.toFixed(4).replace(/0$/, '')} MHz`;
}

/** Label of the first channel: its frequency, else its EchoLink name. */
function channelLabel(links: ChannelLink[] = []): string | null {
  const [first] = [...links].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
  );
  if (!first) return null;
  if (first.simplexFrequency) {
    const simplex = Number(first.simplexFrequency);
    return Number.isFinite(simplex)
      ? megahertz(simplex)
      : first.simplexFrequency;
  }
  const channel = first.communicationChannel;
  const frequency =
    channel?.txFrequency ?? channel?.rxFrequency ?? channel?.aprsFrequency;
  if (frequency) return megahertz(Number(frequency));
  return channel?.echolinkName || null;
}

@Injectable()
export class ContestProgressService {
  constructor(
    private readonly contestService: ContestService,
    private readonly membershipService: MembershipService,
    private readonly schedulerService: NetSchedulerService,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(LogbookEntry)
    private readonly entryRepository: Repository<LogbookEntry>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
  ) {}

  async getMyProgress(contestId: string, periodKey: string, userId: string) {
    const operator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!operator) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    const contest = await this.contestService.findById(contestId);
    // Also answers 404 for an unknown period key.
    const { status, standings } = await this.contestService.getStandings(
      contest,
      periodKey,
    );
    const period = listPeriods(contest, new Date()).find(
      (p) => p.key === periodKey,
    );
    const row = standings.find((r) => r.operatorId === operator.id);
    const netMetric =
      contest.metric === ContestMetric.NET_PARTICIPATION ||
      contest.metric === ContestMetric.NET_CONTROL;

    return {
      score: row?.score ?? 0,
      rank: row?.rank ?? null,
      threshold: contest.thresholdValue,
      rankCount: contest.rankCount,
      pendingQsoCount: netMetric
        ? 0
        : await this.entryRepository.count({
            where: {
              operatorId: operator.id,
              status: LogbookEntryStatus.UNCONFIRMED,
              qsoAt: And(MoreThanOrEqual(period.start), LessThan(period.end)),
            },
          }),
      remaining:
        netMetric && status === 'OPEN'
          ? await this.getRemaining(contest, period, userId)
          : [],
    };
  }

  private async getRemaining(
    contest: Contest,
    period: ContestPeriod,
    userId: string,
  ): Promise<RemainingNet[]> {
    const branchIds = contest.branch.isHeadquarters
      ? (await this.membershipService.getUserBranches(userId)).map(
          (m) => m.branchId,
        )
      : [contest.branchId];
    if (branchIds.length === 0) return [];
    const now = new Date();

    const nets = await this.netRepository.find({
      where: {
        branchId: In(branchIds),
        startedAt: IsNull(),
        endedAt: IsNull(),
        scheduledAt: And(MoreThan(now), LessThan(period.end)),
      },
      relations: { communicationChannels: { communicationChannel: true } },
      order: { scheduledAt: 'ASC' },
      take: REMAINING_LIMIT,
    });
    const items: RemainingNet[] = nets.map((net) => ({
      netId: net.id,
      schedulerId: net.schedulerId ?? null,
      branchId: net.branchId,
      name: net.name,
      scheduledAt: net.scheduledAt.toISOString(),
      channel: channelLabel(net.communicationChannels),
    }));

    const schedulers = await this.schedulerRepository.find({
      where: { branchId: In(branchIds), isActive: true },
      relations: { communicationChannels: { communicationChannel: true } },
    });
    for (const scheduler of schedulers) {
      const upcoming = await this.schedulerService.getUpcomingNets(
        scheduler.id,
        REMAINING_LIMIT,
      );
      for (const next of upcoming) {
        const at = new Date(next.scheduledAt);
        if (at <= now || at >= period.end) continue;
        items.push({
          netId: null,
          schedulerId: scheduler.id,
          branchId: scheduler.branchId,
          name: next.name,
          scheduledAt: at.toISOString(),
          channel: channelLabel(scheduler.communicationChannels),
        });
      }
    }

    return items
      .sort((a, b) => a.scheduledAt.localeCompare(b.scheduledAt))
      .slice(0, REMAINING_LIMIT);
  }
}
