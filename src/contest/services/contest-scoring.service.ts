import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Contest } from '../entities/contest.entity';
import { ContestMetric } from '../enums/contest-metric.enum';
import { Attendee } from '../../net/entities/attendee.entity';
import { Net } from '../../net/entities/net.entity';
import { Branch } from '../../branch/entities/branch.entity';
import { Operator } from '../../operator/entities/operator.entity';
import { VerifiedQsoService } from '../../logbook/services/verified-qso.service';
import { ContestPeriod } from '../utils/contest-periods';
import {
  confirmedQsoKey,
  dedupeItems,
  denseRank,
} from '../utils/contest-scoring.util';

export interface ContestItem {
  operatorId: string;
  at: Date;
  kind: 'net' | 'qso';
  netId?: string;
  netName?: string;
  stationCallSign?: string;
  counterpart?: string;
  band?: string | null;
  mode?: string | null;
  key: string;
}

export interface StandingsRow {
  operatorId: string;
  callSign: string;
  operatorName: string;
  score: number;
  rank: number;
}

@Injectable()
export class ContestScoringService {
  constructor(
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    private readonly verifiedQsoService: VerifiedQsoService,
  ) {}

  private async isHeadquarters(branchId: string): Promise<boolean> {
    const branch = await this.branchRepository.findOne({
      where: { id: branchId },
      select: { isHeadquarters: true },
    });
    return branch?.isHeadquarters ?? false;
  }

  private async collectItems(
    contest: Contest,
    period: ContestPeriod,
  ): Promise<ContestItem[]> {
    const hq = await this.isHeadquarters(contest.branchId);
    const { start, end } = period;
    const items: ContestItem[] = [];

    if (
      contest.metric === ContestMetric.NET_PARTICIPATION ||
      contest.metric === ContestMetric.NET_CONTROL
    ) {
      const netQb = this.netRepository
        .createQueryBuilder('net')
        .innerJoinAndSelect('net.operator', 'operator')
        .where('net.startedAt >= :start AND net.startedAt < :end', {
          start,
          end,
        });
      if (!hq) {
        netQb.andWhere('net.branchId = :branchId', {
          branchId: contest.branchId,
        });
      }
      const nets = await netQb.getMany();

      if (contest.metric === ContestMetric.NET_PARTICIPATION) {
        if (nets.length === 0) return items;
        const attendees = await this.attendeeRepository
          .createQueryBuilder('attendee')
          .innerJoinAndSelect('attendee.operator', 'operator')
          .innerJoinAndSelect('attendee.net', 'net')
          .where('attendee.netId IN (:...netIds)', {
            netIds: nets.map((n) => n.id),
          })
          .getMany();
        for (const a of attendees) {
          const operatorId = a.operator?.id;
          if (!operatorId) continue;
          items.push({
            operatorId,
            at: a.net.startedAt,
            kind: 'net',
            netId: a.net.id,
            netName: a.net.name,
            stationCallSign: a.net.callSign,
            key: `${operatorId}|${a.net.id}`,
          });
        }
      }

      if (contest.metric === ContestMetric.NET_CONTROL) {
        for (const net of nets) {
          if (!net.endedAt) continue;
          const operatorId = net.operator?.id;
          if (!operatorId) continue;
          items.push({
            operatorId,
            at: net.startedAt,
            kind: 'net',
            netId: net.id,
            netName: net.name,
            stationCallSign: net.callSign,
            key: `${operatorId}|${net.id}`,
          });
        }
      }
    }

    if (
      contest.metric === ContestMetric.CONFIRMED_QSO ||
      contest.metric === ContestMetric.UNIQUE_STATIONS
    ) {
      const verified = await this.verifiedQsoService.getVerifiedQsos({
        from: start,
        to: end,
      });
      const netCounterparts = new Map<string, Set<string>>();
      for (const v of verified) {
        if (v.source !== 'net') continue;
        if (!netCounterparts.has(v.operatorId)) {
          netCounterparts.set(v.operatorId, new Set());
        }
        netCounterparts.get(v.operatorId).add(v.counterpartPlain);
      }
      for (const v of verified) {
        const key =
          contest.metric === ContestMetric.CONFIRMED_QSO
            ? confirmedQsoKey(
                v.operatorId,
                v.counterpartPlain,
                v.source,
                v.band,
                v.mode,
                netCounterparts.get(v.operatorId) ?? new Set(),
              )
            : `${v.operatorId}|${v.counterpartPlain}`;
        items.push({
          operatorId: v.operatorId,
          at: v.at,
          kind: 'qso',
          counterpart: v.counterpartPlain,
          band: v.band,
          mode: v.mode,
          netId: v.netId ?? undefined,
          key,
        });
      }
    }

    return items;
  }

  async computeStandings(
    contest: Contest,
    period: ContestPeriod,
  ): Promise<StandingsRow[]> {
    const items = await this.collectItems(contest, period);
    return this.standingsFromItems(items);
  }

  /** Standings plus every listed operator's breakdown, from one data pass. */
  async computeResult(
    contest: Contest,
    period: ContestPeriod,
  ): Promise<{
    standings: StandingsRow[];
    breakdowns: Record<string, ReturnType<typeof this.toBreakdown>>;
  }> {
    const items = await this.collectItems(contest, period);
    const standings = await this.standingsFromItems(items);
    const breakdowns: Record<string, ReturnType<typeof this.toBreakdown>> = {};
    for (const row of standings) {
      breakdowns[row.operatorId] = this.toBreakdown(
        items.filter((i) => i.operatorId === row.operatorId),
      );
    }
    return { standings, breakdowns };
  }

  private async standingsFromItems(
    items: ContestItem[],
  ): Promise<StandingsRow[]> {
    const deduped = dedupeItems(
      items,
      (i) => i.key,
      (i) => i.at,
    );
    const scoreMap = new Map<string, number>();
    for (const d of deduped) {
      if (!d.counted) continue;
      scoreMap.set(d.operatorId, (scoreMap.get(d.operatorId) ?? 0) + 1);
    }
    const operatorIds = [...scoreMap.keys()];
    const operators =
      operatorIds.length > 0
        ? await this.operatorRepository.find({ where: { id: In(operatorIds) } })
        : [];
    const info = new Map(
      operators.map((o) => [o.id, { callSign: o.callSign, name: o.fullName }]),
    );
    const rows = [...scoreMap.entries()].map(([operatorId, score]) => ({
      operatorId,
      callSign: info.get(operatorId)?.callSign ?? '',
      operatorName: info.get(operatorId)?.name ?? '',
      score,
    }));
    return denseRank(rows);
  }

  async computeBreakdown(
    contest: Contest,
    period: ContestPeriod,
    operatorId: string,
  ) {
    const items = await this.collectItems(contest, period);
    return this.toBreakdown(items.filter((i) => i.operatorId === operatorId));
  }

  private toBreakdown(mine: ContestItem[]) {
    const deduped = dedupeItems(
      mine,
      (i) => i.key,
      (i) => i.at,
    );
    return deduped.map((d) => ({
      kind: d.kind,
      at: d.at,
      netId: d.netId,
      netName: d.netName,
      stationCallSign: d.stationCallSign,
      counterpart: d.counterpart,
      band: d.band,
      mode: d.mode,
      counted: d.counted,
      reason: d.reason,
    }));
  }
}
