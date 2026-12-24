import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Repository } from 'typeorm';
import { Contest } from '../entities/contest.entity';
import { ContestResult } from '../entities/contest-result.entity';
import { ContestAward } from '../entities/contest-award.entity';
import { ContestMetric } from '../enums/contest-metric.enum';
import { ContestRecurrence } from '../enums/contest-recurrence.enum';
import { CreateContestDto } from '../dto/create-contest.dto';
import { UpdateContestDto } from '../dto/update-contest.dto';
import { ContestQueryDto } from '../dto/contest-query.dto';
import {
  ContestPeriod,
  isAlignedToPeriodStart,
  listPeriods,
  pickCurrentPeriod,
  periodStatus,
} from '../utils/contest-periods';
import { CertificateTemplateService } from '../../certificate-template/certificate-template.service';
import { ContestScoringService } from './contest-scoring.service';
import {
  ActivityEvent,
  ACTIVITY_EVENT,
} from '../../activity/events/activity.events';
import {
  ActivityType,
  EntityType,
} from '../../activity/enums/activity-type.enum';
import { FacetsDto } from '../../shared/dto/facet.dto';
import { buildFacet } from '../../shared/utils/facets';

const CONTEST_LIST_STATUSES = ['active', 'upcoming', 'past'] as const;
type ContestListStatus = (typeof CONTEST_LIST_STATUSES)[number];

@Injectable()
export class ContestService {
  constructor(
    @InjectRepository(Contest)
    private readonly contestRepository: Repository<Contest>,
    @InjectRepository(ContestResult)
    private readonly resultRepository: Repository<ContestResult>,
    @InjectRepository(ContestAward)
    private readonly awardRepository: Repository<ContestAward>,
    private readonly certificateTemplateService: CertificateTemplateService,
    private readonly scoringService: ContestScoringService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  private async validateTemplate(
    templateId: string | null | undefined,
    branchId: string,
  ): Promise<void> {
    if (!templateId) return;
    await this.certificateTemplateService.findOne(templateId, branchId);
  }

  private async validateInput(
    dto: {
      name?: string;
      description?: string | null;
      metric?: ContestMetric;
      recurrence?: ContestRecurrence;
      startsAt?: string;
      endsAt?: string | null;
      graceHours?: number;
      rankCount?: number | null;
      thresholdValue?: number | null;
      rankCertificateTemplateId?: string | null;
      thresholdCertificateTemplateId?: string | null;
    },
    branchId: string,
    isCreate: boolean,
  ): Promise<{ startsAt: Date; endsAt: Date | null; graceHours: number }> {
    const startsAt = new Date(dto.startsAt);
    const endsAt = dto.endsAt != null ? new Date(dto.endsAt) : null;
    const graceHours = dto.graceHours ?? 72;

    if (isCreate) {
      if (startsAt.getTime() < Date.now()) {
        throw new BadRequestException('error.contestStartInPast');
      }
    }

    const recurrence = dto.recurrence ?? ContestRecurrence.ONE_TIME;
    if (recurrence === ContestRecurrence.ONE_TIME) {
      if (!dto.endsAt) {
        throw new BadRequestException('error.invalidData');
      }
      if (startsAt.getTime() >= endsAt.getTime()) {
        throw new BadRequestException('error.invalidData');
      }
    } else {
      if (!isAlignedToPeriodStart(recurrence, startsAt)) {
        throw new BadRequestException('error.contestStartNotAligned');
      }
      if (endsAt && endsAt.getTime() <= startsAt.getTime()) {
        throw new BadRequestException('error.invalidData');
      }
    }

    const hasRank = dto.rankCount != null;
    const hasThreshold = dto.thresholdValue != null;
    if (!hasRank && !hasThreshold) {
      throw new BadRequestException('error.contestNoResultRule');
    }
    if (hasRank && !dto.rankCertificateTemplateId) {
      throw new BadRequestException('error.invalidData');
    }
    if (hasThreshold && !dto.thresholdCertificateTemplateId) {
      throw new BadRequestException('error.invalidData');
    }
    await this.validateTemplate(dto.rankCertificateTemplateId, branchId);
    await this.validateTemplate(dto.thresholdCertificateTemplateId, branchId);

    return { startsAt, endsAt, graceHours };
  }

  async create(
    dto: CreateContestDto,
    branchId: string,
    actorCallSign: string,
  ): Promise<Contest> {
    const { startsAt, endsAt, graceHours } = await this.validateInput(
      dto,
      branchId,
      true,
    );

    const contest = this.contestRepository.create({
      branchId,
      name: dto.name,
      description: dto.description ?? null,
      metric: dto.metric,
      recurrence: dto.recurrence,
      startsAt,
      endsAt,
      graceHours,
      rankCount: dto.rankCount ?? null,
      rankCertificateTemplateId: dto.rankCertificateTemplateId ?? null,
      thresholdValue: dto.thresholdValue ?? null,
      thresholdCertificateTemplateId:
        dto.thresholdCertificateTemplateId ?? null,
      cancelledAt: null,
      createdBy: actorCallSign,
      updatedBy: [],
    });

    const saved = await this.contestRepository.save(contest);
    this.eventEmitter.emit(
      ACTIVITY_EVENT,
      new ActivityEvent(
        ActivityType.CONTEST_CREATED,
        EntityType.CONTEST,
        saved.id,
        null,
        actorCallSign,
        null,
        { contestId: saved.id, name: saved.name },
      ),
    );
    return saved;
  }

  async findByIdAndBranch(id: string, branchId: string): Promise<Contest> {
    const contest = await this.contestRepository.findOne({
      where: { id, branchId },
      relations: { branch: true },
    });
    if (!contest) throw new NotFoundException('error.notFound');
    return contest;
  }

  async update(
    id: string,
    branchId: string,
    dto: UpdateContestDto,
    actorCallSign: string,
  ): Promise<Contest> {
    const contest = await this.findByIdAndBranch(id, branchId);
    if (contest.cancelledAt) {
      throw new BadRequestException('error.contestLocked');
    }
    const now = Date.now();
    const started = contest.startsAt.getTime() <= now;

    if (started) {
      if (
        (dto.metric !== undefined && dto.metric !== contest.metric) ||
        (dto.recurrence !== undefined &&
          dto.recurrence !== contest.recurrence) ||
        (dto.startsAt !== undefined &&
          new Date(dto.startsAt).getTime() !== contest.startsAt.getTime()) ||
        (dto.rankCount !== undefined && dto.rankCount !== contest.rankCount) ||
        (dto.thresholdValue !== undefined &&
          dto.thresholdValue !== contest.thresholdValue)
      ) {
        throw new BadRequestException('error.contestLocked');
      }
    }

    if (dto.name !== undefined) contest.name = dto.name;
    if (dto.description !== undefined) contest.description = dto.description;
    if (dto.graceHours !== undefined) contest.graceHours = dto.graceHours;
    if (dto.rankCertificateTemplateId !== undefined) {
      contest.rankCertificateTemplateId = dto.rankCertificateTemplateId;
    }
    if (dto.thresholdCertificateTemplateId !== undefined) {
      contest.thresholdCertificateTemplateId =
        dto.thresholdCertificateTemplateId;
    }

    if (!started) {
      if (dto.metric !== undefined) contest.metric = dto.metric;
      if (dto.recurrence !== undefined) contest.recurrence = dto.recurrence;
      if (dto.rankCount !== undefined) contest.rankCount = dto.rankCount;
      if (dto.thresholdValue !== undefined)
        contest.thresholdValue = dto.thresholdValue;
      if (dto.startsAt !== undefined) contest.startsAt = new Date(dto.startsAt);
    }

    if (dto.endsAt !== undefined) {
      if (contest.recurrence === ContestRecurrence.ONE_TIME) {
        // One-time endsAt is editable only before the start.
        if (started) {
          if (
            dto.endsAt == null ||
            new Date(dto.endsAt).getTime() !== contest.endsAt?.getTime()
          ) {
            throw new BadRequestException('error.contestLocked');
          }
        } else {
          contest.endsAt = dto.endsAt != null ? new Date(dto.endsAt) : null;
        }
      } else if (dto.endsAt != null) {
        const newEnd = new Date(dto.endsAt);
        const nowDate = new Date();
        const started_ = listPeriods(contest, nowDate).filter(
          (p) => p.start.getTime() <= nowDate.getTime(),
        );
        const currentEnd =
          started_.length > 0
            ? started_[started_.length - 1].end
            : contest.startsAt;
        if (newEnd.getTime() < currentEnd.getTime()) {
          throw new BadRequestException('error.invalidData');
        }
        contest.endsAt = newEnd;
      } else {
        contest.endsAt = null;
      }
    }

    // Validate the merged result (alignment, result rules, templates).
    await this.validateInput(
      {
        recurrence: contest.recurrence,
        startsAt: contest.startsAt.toISOString(),
        endsAt: contest.endsAt ? contest.endsAt.toISOString() : null,
        graceHours: contest.graceHours,
        rankCount: contest.rankCount,
        thresholdValue: contest.thresholdValue,
        rankCertificateTemplateId: contest.rankCertificateTemplateId,
        thresholdCertificateTemplateId: contest.thresholdCertificateTemplateId,
      },
      branchId,
      !started && dto.startsAt !== undefined,
    );

    contest.updatedBy = [...(contest.updatedBy || []), actorCallSign];
    return this.contestRepository.save(contest);
  }

  async cancel(
    id: string,
    branchId: string,
    actorCallSign: string,
  ): Promise<Contest> {
    const contest = await this.findByIdAndBranch(id, branchId);
    if (!contest.cancelledAt) {
      contest.cancelledAt = new Date();
      await this.contestRepository.save(contest);
      this.eventEmitter.emit(
        ACTIVITY_EVENT,
        new ActivityEvent(
          ActivityType.CONTEST_CANCELLED,
          EntityType.CONTEST,
          contest.id,
          null,
          actorCallSign,
          null,
          { contestId: contest.id, name: contest.name },
        ),
      );
    }
    return contest;
  }

  async delete(id: string, branchId: string): Promise<void> {
    const contest = await this.findByIdAndBranch(id, branchId);
    if (contest.startsAt.getTime() <= Date.now()) {
      throw new BadRequestException('error.contestLocked');
    }
    await this.contestRepository.delete(id);
  }

  private async hasResult(
    contestId: string,
    periodKey: string,
  ): Promise<boolean> {
    const count = await this.resultRepository.count({
      where: { contestId, periodKey },
    });
    return count > 0;
  }

  async getPeriods(
    contest: Contest,
  ): Promise<Array<ContestPeriod & { status: string; finalized: boolean }>> {
    const now = new Date();
    const periods = listPeriods(contest, now);
    const result: Array<
      ContestPeriod & { status: string; finalized: boolean }
    > = [];
    for (const period of periods) {
      const finalized = await this.hasResult(contest.id, period.key);
      result.push({
        ...period,
        finalized,
        status: periodStatus(period, now, finalized, !!contest.cancelledAt),
      });
    }
    return result;
  }

  async findOneDetail(id: string): Promise<Record<string, unknown>> {
    const contest = await this.contestRepository.findOne({
      where: { id },
      relations: {
        branch: true,
        rankCertificateTemplate: true,
        thresholdCertificateTemplate: true,
      },
    });
    if (!contest) throw new NotFoundException('error.notFound');
    const periods = await this.getPeriods(contest);
    const {
      branch,
      rankCertificateTemplate,
      thresholdCertificateTemplate,
      ...definition
    } = contest;
    return {
      ...definition,
      organizer: {
        id: branch.id,
        name: branch.name,
        isHeadquarters: branch.isHeadquarters,
      },
      rankCertificateTemplateName: rankCertificateTemplate?.name ?? null,
      thresholdCertificateTemplateName:
        thresholdCertificateTemplate?.name ?? null,
      periods,
    };
  }

  async findById(id: string): Promise<Contest> {
    const contest = await this.contestRepository.findOne({
      where: { id },
      relations: { branch: true },
    });
    if (!contest) throw new NotFoundException('error.notFound');
    return contest;
  }

  private async resolvePeriod(
    contest: Contest,
    periodKey: string,
  ): Promise<ContestPeriod> {
    const periods = listPeriods(contest, new Date());
    const period = periods.find((p) => p.key === periodKey);
    if (!period) throw new NotFoundException('error.notFound');
    return period;
  }

  async getStandings(contest: Contest, periodKey: string) {
    const period = await this.resolvePeriod(contest, periodKey);
    const result = await this.resultRepository.findOne({
      where: { contestId: contest.id, periodKey },
    });
    if (result) {
      return {
        status: 'FINALIZED',
        finalizesAt: period.finalizesAt,
        standings: result.standings.map((row) => ({
          ...row,
          awards: this.awardsForScore(contest, row),
        })),
      };
    }
    const now = new Date();
    const status = periodStatus(period, now, false, !!contest.cancelledAt);
    if (status === 'UPCOMING') {
      return { status, finalizesAt: period.finalizesAt, standings: [] };
    }
    const rows = await this.scoringService.computeStandings(contest, period);
    return {
      status,
      finalizesAt: period.finalizesAt,
      standings: rows.map((row) => ({
        ...row,
        awards: this.awardsForScore(contest, row),
      })),
    };
  }

  private awardsForScore(
    contest: Contest,
    row: { score: number; rank: number },
  ): Array<'RANK' | 'THRESHOLD'> {
    const awards: Array<'RANK' | 'THRESHOLD'> = [];
    if (contest.rankCount != null && row.rank <= contest.rankCount)
      awards.push('RANK');
    if (contest.thresholdValue != null && row.score >= contest.thresholdValue)
      awards.push('THRESHOLD');
    return awards;
  }

  async getBreakdown(contest: Contest, periodKey: string, operatorId: string) {
    const period = await this.resolvePeriod(contest, periodKey);
    // A finalized period serves the snapshot taken at finalization.
    const result = await this.resultRepository.findOne({
      where: { contestId: contest.id, periodKey },
    });
    if (result) return result.breakdowns?.[operatorId] ?? [];
    return this.scoringService.computeBreakdown(contest, period, operatorId);
  }

  async getOperatorAwards(operatorId: string) {
    return this.awardRepository.find({
      where: { operatorId },
      relations: { contest: true },
      order: { issuedAt: 'DESC' },
    });
  }

  async findAward(id: string): Promise<ContestAward> {
    const award = await this.awardRepository.findOne({
      where: { id },
      relations: { contest: true, operator: true, certificateTemplate: true },
    });
    if (!award) throw new NotFoundException('error.notFound');
    return award;
  }

  async findResult(
    contestId: string,
    periodKey: string,
  ): Promise<ContestResult | null> {
    return this.resultRepository.findOne({ where: { contestId, periodKey } });
  }

  async findAll(query: ContestQueryDto): Promise<{
    data: unknown[];
    total: number;
    organizers: Array<{ id: string; name: string; isHeadquarters: boolean }>;
    facets?: FacetsDto;
  }> {
    const pageNumber = query.pageNumber ?? 1;
    const pageSize = Math.min(query.pageSize ?? 50, 100);
    const qb = this.contestRepository
      .createQueryBuilder('contest')
      .leftJoinAndSelect('contest.branch', 'branch')
      .leftJoinAndSelect('contest.rankCertificateTemplate', 'rankTemplate')
      .leftJoinAndSelect(
        'contest.thresholdCertificateTemplate',
        'thresholdTemplate',
      )
      .orderBy('contest.startsAt', 'DESC')
      .addOrderBy('contest.id', 'ASC');

    const organizersQb = this.contestRepository
      .createQueryBuilder('c')
      .innerJoin('c.branch', 'b')
      .select([
        'b.id AS id',
        'b.name AS name',
        'b."isHeadquarters" AS "isHeadquarters"',
      ])
      .distinct(true);
    const organizersRaw = await organizersQb.getRawMany();
    const organizers = organizersRaw.map((o) => ({
      id: o.id,
      name: o.name,
      isHeadquarters: o.isHeadquarters,
    }));

    const status = query.status ?? 'active';
    const now = new Date();
    const all = await qb.getMany();
    const resultRows = await this.resultRepository.find({
      select: { contestId: true, periodKey: true },
    });
    const finalizedKeys = new Set(
      resultRows.map((r) => `${r.contestId}:${r.periodKey}`),
    );
    const statusesOf = (contest: Contest) =>
      listPeriods(contest, now).map((p) => ({
        period: p,
        status: periodStatus(
          p,
          now,
          finalizedKeys.has(`${contest.id}:${p.key}`),
          !!contest.cancelledAt,
        ),
      }));
    // A period past finalizesAt that is not stored yet (cron lag) is no longer live.
    const isLive = (e: { period: ContestPeriod; status: string }) =>
      (e.status === 'OPEN' || e.status === 'GRACE') &&
      now.getTime() < e.period.finalizesAt.getTime();
    const matchesStatus = (contest: Contest, wanted: ContestListStatus) => {
      const entries = statusesOf(contest);
      if (wanted === 'active') return entries.some(isLive);
      if (wanted === 'upcoming') {
        return (
          !contest.cancelledAt && contest.startsAt.getTime() > now.getTime()
        );
      }
      return (
        (!!contest.cancelledAt ||
          contest.startsAt.getTime() <= now.getTime()) &&
        !entries.some(isLive)
      );
    };
    const matchesBranch = (contest: Contest) =>
      !query.branchId || contest.branchId === query.branchId;
    const filtered = all.filter(
      (contest) => matchesBranch(contest) && matchesStatus(contest, status),
    );
    const facets: FacetsDto | undefined =
      pageNumber === 1
        ? {
            status: buildFacet(
              all
                .filter(matchesBranch)
                .flatMap((contest) =>
                  CONTEST_LIST_STATUSES.filter((value) =>
                    matchesStatus(contest, value),
                  ),
                ),
              (value) => value,
              CONTEST_LIST_STATUSES.map((value) => ({ value })),
            ),
            branchId: buildFacet(
              all.filter((contest) => matchesStatus(contest, status)),
              (contest) => contest.branchId,
              organizers.map((o) => ({ value: o.id, label: o.name })),
            ),
          }
        : undefined;

    const total = filtered.length;
    const start = (pageNumber - 1) * pageSize;
    const data = filtered.slice(start, start + pageSize).map((contest) => {
      const entries = statusesOf(contest);
      const current = pickCurrentPeriod(entries, now);
      return {
        id: contest.id,
        name: contest.name,
        description: contest.description,
        metric: contest.metric,
        recurrence: contest.recurrence,
        startsAt: contest.startsAt,
        endsAt: contest.endsAt,
        graceHours: contest.graceHours,
        rankCount: contest.rankCount,
        thresholdValue: contest.thresholdValue,
        cancelledAt: contest.cancelledAt,
        organizerName: contest.branch?.name ?? '',
        currentPeriodKey: current?.period.key ?? null,
        currentPeriodStart: current?.period.start.toISOString() ?? null,
        currentPeriodEnd: current?.period.end.toISOString() ?? null,
        currentPeriodStatus: current?.status ?? null,
      };
    });

    return { data, total, organizers, ...(facets ? { facets } : {}) };
  }
}
