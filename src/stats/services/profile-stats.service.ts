import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, Not, Repository } from 'typeorm';
import type { AuthUser } from '../../auth/types/auth.types';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { MembershipStatus } from '../../branch/enums/membership-status.enum';
import { ContestCertificateService } from '../../contest/services/contest-certificate.service';
import { LogbookEntry } from '../../logbook/entities/logbook-entry.entity';
import { LogbookEntryStatus } from '../../logbook/enums/logbook-entry-status.enum';
import { LogbookService } from '../../logbook/services/logbook.service';
import { Attendee } from '../../net/entities/attendee.entity';
import { Net } from '../../net/entities/net.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { toPlanData } from '../../net-scheduler/utils/plan-data.util';
import {
  addDaysToDateStr,
  classifyNetSchedulerStatus,
} from '../../net-scheduler/utils/net-scheduler-status.util';
import { Operator } from '../../operator/entities/operator.entity';
import {
  todayIstanbul,
  toIstanbulDate,
} from '../../operator/utils/call-sign-period.util';
import { distanceKm, maidenheadCentre } from '../../qth/utils/maidenhead.util';
import { extractPlainCallSign } from '../../shared/utils/call-sign.util';
import {
  ActivityItem,
  ContestAwardItem,
  PlanStreak,
  ProfileCalendar,
  ProfileRecords,
  ProfileStats,
  QsoProvince,
} from '../types/profile-stats.types';
import { derivePlace } from '../utils/qso-location.util';
import { sessionStreak } from '../utils/streak.util';
import { GoalsService } from './goals.service';
import { QsoLocationService } from './qso-location.service';

const ACTIVITY_LIMIT = 5;
const RECENT_QSO_LIMIT = 3;

/** A completed çevrim the operator took part in (attendee row or manager). */
interface Participation {
  net: Net;
  /** Absent when the operator only managed the çevrim. */
  attendee: Attendee | null;
}

type LogbookItem = Awaited<ReturnType<LogbookService['findItems']>>[number];

const COMPLETED = { startedAt: Not(IsNull()), endedAt: Not(IsNull()) };

const day = (net: Net) => toIstanbulDate(net.startedAt);

@Injectable()
export class ProfileStatsService {
  constructor(
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
    @InjectRepository(LogbookEntry)
    private readonly entryRepository: Repository<LogbookEntry>,
    private readonly logbookService: LogbookService,
    private readonly awardService: ContestCertificateService,
    private readonly qsoLocationService: QsoLocationService,
    private readonly goalsService: GoalsService,
  ) {}

  async getProfileStats(
    operatorId: string,
    viewer: Pick<AuthUser, 'id' | 'callSign'>,
  ): Promise<ProfileStats> {
    const operator = await this.operatorRepository.findOne({
      where: { id: operatorId },
    });
    if (!operator) throw new NotFoundException('error.notFound');
    const isOwn = operator.user?.id === viewer.id;

    const [participations, managedCount, memberships, awards] =
      await Promise.all([
        this.findParticipations(operator.id),
        this.netRepository.count({
          where: { operator: { id: operator.id }, ...COMPLETED },
        }),
        this.membershipRepository.find({
          where: {
            operatorId: operator.id,
            status: MembershipStatus.APPROVED,
          },
        }),
        this.awardService.listOperatorAwards(
          operator.id,
          viewer.id,
          viewer.callSign,
        ),
      ]);

    const [calendar, series] = await Promise.all([
      this.buildCalendar(participations, memberships),
      this.buildSeries(participations),
    ]);

    const records: ProfileRecords = {
      streaks: series.streaks,
      first: participations.length
        ? {
            netId: participations[0].net.id,
            name: participations[0].net.name,
            date: day(participations[0].net),
          }
        : null,
      topSeries: series.topSeries,
      totalParticipations: participations.length,
      managedCount,
    };

    const stats: ProfileStats = {
      isOwn,
      calendar,
      participationPlaces: this.participationPlaces(participations),
      location: operator.gridSquare || null,
      records,
      awards,
      activity: [],
    };

    // D145: everything read from the logbook stays inside this branch.
    let confirmed: LogbookEntry[] = [];
    if (isOwn) {
      const [items, entries, goals] = await Promise.all([
        this.logbookService.findItems(operator.id),
        this.entryRepository.find({
          where: {
            operatorId: operator.id,
            status: LogbookEntryStatus.CONFIRMED,
            confirmedAt: Not(IsNull()),
          },
          order: { confirmedAt: 'DESC' },
          take: ACTIVITY_LIMIT,
        }),
        this.goalsService.getGoals(
          operator.id,
          memberships.map((m) => m.branchId),
        ),
      ]);
      confirmed = entries;
      await this.addQsoStats(stats, operator, items);
      stats.goals = goals;
    }

    stats.activity = await this.buildActivity(
      operator.id,
      isOwn,
      participations,
      awards,
      confirmed,
    );
    return stats;
  }

  /** One per çevrim, oldest first. */
  private async findParticipations(
    operatorId: string,
  ): Promise<Participation[]> {
    const [attendees, managed] = await Promise.all([
      this.attendeeRepository.find({
        where: { operator: { id: operatorId }, net: COMPLETED },
        relations: { net: { branch: true } },
        order: { createdAt: 'ASC' },
      }),
      this.netRepository.find({
        where: { operator: { id: operatorId }, ...COMPLETED },
        relations: { branch: true },
      }),
    ]);

    const byNet = new Map<string, Participation>();
    for (const attendee of attendees) {
      if (!byNet.has(attendee.net.id)) {
        byNet.set(attendee.net.id, { net: attendee.net, attendee });
      }
    }
    for (const net of managed) {
      if (!byNet.has(net.id)) byNet.set(net.id, { net, attendee: null });
    }
    return [...byNet.values()].sort(
      (a, b) => a.net.startedAt.getTime() - b.net.startedAt.getTime(),
    );
  }

  private async buildCalendar(
    participations: Participation[],
    memberships: OperatorBranchMembership[],
  ): Promise<ProfileCalendar | null> {
    const to = todayIstanbul();
    const from = addDaysToDateStr(to, -364);
    const previousFrom = addDaysToDateStr(from, -365);
    const inWindow = (date: string) => date >= from && date <= to;

    const branchStart = new Map<string, string>();
    for (const membership of memberships) {
      const joined = toIstanbulDate(
        membership.processedAt ?? membership.createdAt,
      );
      const first = participations.find(
        (p) => p.net.branchId === membership.branchId,
      );
      const firstDay = first ? day(first.net) : joined;
      branchStart.set(
        membership.branchId,
        firstDay < joined ? firstDay : joined,
      );
    }

    const branchNets = branchStart.size
      ? await this.netRepository.find({
          where: { branchId: In([...branchStart.keys()]), ...COMPLETED },
        })
      : [];
    const memberNets = branchNets.filter(
      (net) => inWindow(day(net)) && day(net) >= branchStart.get(net.branchId),
    );
    const own = participations.filter((p) => inWindow(day(p.net)));
    const attendedIds = new Set(participations.map((p) => p.net.id));

    const nets = new Map<string, Net>();
    for (const net of [...memberNets, ...own.map((p) => p.net)]) {
      nets.set(net.id, net);
    }
    if (nets.size === 0) return null;

    const days = new Map<string, ProfileCalendar['days'][number]>();
    for (const net of [...nets.values()].sort(
      (a, b) => a.startedAt.getTime() - b.startedAt.getTime(),
    )) {
      const date = day(net);
      const entry = days.get(date) ?? { date, attended: false, nets: [] };
      const attended = attendedIds.has(net.id);
      entry.attended ||= attended;
      entry.nets.push({ id: net.id, name: net.name, attended });
      days.set(date, entry);
    }

    // `attended` and `previousAttended` count the same thing: participation in
    // çevrims of member branches.
    const previous = participations.filter((p) => {
      const date = day(p.net);
      return (
        date >= previousFrom && date < from && branchStart.has(p.net.branchId)
      );
    });
    const hadEarlier =
      participations.length > 0 && day(participations[0].net) < from;

    return {
      from,
      to,
      days: [...days.values()],
      total: memberNets.length,
      attended: memberNets.filter((net) => attendedIds.has(net.id)).length,
      attendedAll: own.length,
      previousAttended: hadEarlier ? previous.length : null,
    };
  }

  /** Per-plan streaks and the plan attended most (ad-hoc çevrims ignored). */
  private async buildSeries(participations: Participation[]): Promise<{
    streaks: PlanStreak[];
    topSeries: ProfileRecords['topSeries'];
  }> {
    const own = new Map<string, Net[]>();
    for (const { net } of participations) {
      if (!net.schedulerId) continue;
      own.set(net.schedulerId, [...(own.get(net.schedulerId) ?? []), net]);
    }
    if (own.size === 0) return { streaks: [], topSeries: null };

    const ids = [...own.keys()];
    const [schedulers, sessions] = await Promise.all([
      this.schedulerRepository.find({
        where: { id: In(ids) },
        relations: { branch: true, branchCallSign: true, operator: true },
      }),
      this.netRepository.find({
        where: { schedulerId: In(ids), ...COMPLETED },
        order: { startedAt: 'ASC' },
      }),
    ]);

    const today = todayIstanbul();
    const attendedIds = new Set(participations.map((p) => p.net.id));
    const streaks: PlanStreak[] = [];
    const series: ProfileRecords['topSeries'][] = [];
    const lastAttended = new Map<string, number>();

    for (const id of ids) {
      const planNets = sessions.filter((net) => net.schedulerId === id);
      const scheduler = schedulers.find((s) => s.id === id);
      const name = scheduler?.name ?? planNets[planNets.length - 1].name;
      const plan = toPlanData(scheduler);
      const mine = own.get(id);
      const last = mine[mine.length - 1];
      lastAttended.set(last.id, last.startedAt.getTime());
      series.push({
        name,
        plan,
        count: mine.length,
        lastNetId: last.id,
        lastDate: day(last),
      });

      const streak = sessionStreak(
        planNets.map((net) => ({
          date: day(net),
          attended: attendedIds.has(net.id),
        })),
      );
      if (streak.longest < 2) continue;
      const runs =
        !!scheduler &&
        classifyNetSchedulerStatus(scheduler, true, today) !== 'ended';
      streaks.push({
        schedulerId: id,
        name,
        plan,
        current: runs ? streak.current : null,
        longest: streak.longest,
        longestFrom: streak.longestFrom,
        longestTo: streak.longestTo,
        recent: planNets.slice(-10).map((net) => ({
          netId: net.id,
          date: day(net),
          attended: attendedIds.has(net.id),
        })),
      });
    }

    streaks.sort(
      (a, b) => b.longest - a.longest || a.name.localeCompare(b.name, 'tr'),
    );
    series.sort(
      (a, b) =>
        b.count - a.count ||
        lastAttended.get(b.lastNetId) - lastAttended.get(a.lastNetId),
    );
    return { streaks, topSeries: series[0] };
  }

  private participationPlaces(
    participations: Participation[],
  ): ProfileStats['participationPlaces'] {
    const counts = new Map<string, number>();
    for (const { attendee } of participations) {
      const province = derivePlace(attendee?.country, attendee?.city).province;
      if (province) counts.set(province, (counts.get(province) ?? 0) + 1);
    }
    return [...counts]
      .map(([province, count]) => ({ province, count }))
      .sort((a, b) => b.count - a.count);
  }

  private async addQsoStats(
    stats: ProfileStats,
    operator: Operator,
    items: LogbookItem[],
  ): Promise<void> {
    const sorted = [...items].sort(
      (a, b) => b.qsoAt.getTime() - a.qsoAt.getTime(),
    );
    const locations = await this.qsoLocationService.resolve(
      sorted.map((item) => ({
        callSign: item.counterpartCallSign,
        at: item.qsoAt,
      })),
    );

    const provinces = new Map<string, QsoProvince>();
    sorted.forEach((item, i) => {
      const { province } = locations[i];
      if (!province) return;
      const entry = provinces.get(province) ?? {
        province,
        count: 0,
        confirmed: false,
        recent: [],
      };
      entry.count++;
      entry.confirmed ||=
        String(item.status) !== String(LogbookEntryStatus.UNCONFIRMED);
      if (entry.recent.length < RECENT_QSO_LIMIT) {
        entry.recent.push({
          callSign: item.counterpartCallSign,
          date: toIstanbulDate(item.qsoAt),
        });
      }
      provinces.set(province, entry);
    });

    stats.qsoProvinces = [...provinces.values()].sort(
      (a, b) => b.count - a.count,
    );
    stats.pendingQsoCount = items.filter(
      (item) => String(item.status) === String(LogbookEntryStatus.UNCONFIRMED),
    ).length;
    stats.records.qso = {
      entries: items.length,
      stations: new Set(
        items.map((item) => extractPlainCallSign(item.counterpartCallSign)),
      ).size,
    };
    stats.records.farthestQso = await this.farthestQso(
      operator,
      sorted,
      locations,
    );
  }

  /** From the own point to the centre of the counterpart's grid square. */
  private async farthestQso(
    operator: Operator,
    items: LogbookItem[],
    locations: { province: string | null; gridSquare: string | null }[],
  ): Promise<ProfileRecords['farthestQso']> {
    const own = await this.operatorRepository.findOne({
      where: { id: operator.id },
      select: { id: true, latitude: true, longitude: true },
      loadEagerRelations: false,
    });
    const origin =
      own?.latitude != null && own.longitude != null
        ? { lat: own.latitude, lng: own.longitude }
        : maidenheadCentre(operator.gridSquare);
    if (!origin) return null;

    let farthest: ProfileRecords['farthestQso'] = null;
    items.forEach((item, i) => {
      const target = maidenheadCentre(locations[i].gridSquare);
      if (!target) return;
      const km = Math.round(distanceKm(origin, target));
      if (!farthest || km > farthest.km) {
        farthest = {
          callSign: item.counterpartCallSign,
          province: locations[i].province,
          km,
        };
      }
    });
    return farthest;
  }

  private async buildActivity(
    operatorId: string,
    isOwn: boolean,
    participations: Participation[],
    awards: ContestAwardItem[],
    confirmed: LogbookEntry[],
  ): Promise<ActivityItem[]> {
    const recent = participations.slice(-ACTIVITY_LIMIT);
    const positions = await this.findPositions(
      operatorId,
      recent.filter((p) => p.attendee).map((p) => p.net.id),
    );

    const items: ActivityItem[] = recent.map(({ net, attendee }) => {
      const base = {
        date: net.startedAt.toISOString(),
        netId: net.id,
        netName: net.name,
        position: positions.get(net.id) ?? null,
      };
      // Certificates are offered to the owner only.
      if (isOwn && attendee && net.certificateTemplateId) {
        return {
          ...base,
          type: 'netCertificate',
          netDate: net.endedAt.toISOString(),
          branchName: net.branch.name,
          certificateTemplateId: net.certificateTemplateId,
          attendeeId: attendee.id,
        };
      }
      return { ...base, type: 'net' };
    });

    for (const award of awards) {
      const issuedAt = new Date(award.issuedAt).toISOString();
      items.push({
        type: 'award',
        date: issuedAt,
        issuedAt,
        awardId: award.id,
        awardType: award.type,
        contestId: award.contestId,
        contestName: award.contestName,
        periodKey: award.periodKey,
        rank: award.rank,
        canDownload: award.canDownload,
      });
    }
    for (const entry of confirmed) {
      const confirmedAt = entry.confirmedAt.toISOString();
      items.push({
        type: 'qso',
        date: confirmedAt,
        confirmedAt,
        callSign: entry.counterpartCallSign,
        band: entry.band,
        mode: entry.mode,
      });
    }

    return items
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, ACTIVITY_LIMIT);
  }

  /** 1-based order of the operator's row by `createdAt`, per çevrim. */
  private async findPositions(
    operatorId: string,
    netIds: string[],
  ): Promise<Map<string, number>> {
    const positions = new Map<string, number>();
    if (netIds.length === 0) return positions;
    const rows = await this.attendeeRepository.find({
      where: { net: { id: In(netIds) } },
      relations: { net: true, operator: true },
      order: { createdAt: 'ASC' },
    });
    const seen = new Map<string, number>();
    for (const row of rows) {
      const order = (seen.get(row.net.id) ?? 0) + 1;
      seen.set(row.net.id, order);
      if (row.operator?.id === operatorId && !positions.has(row.net.id)) {
        positions.set(row.net.id, order);
      }
    }
    return positions;
  }
}
