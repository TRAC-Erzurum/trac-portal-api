import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { Branch } from '../entities/branch.entity';
import { OperatorBranchMembership } from '../entities/operator-branch-membership.entity';
import { MembershipStatus } from '../enums/membership-status.enum';
import { Net } from '../../net/entities/net.entity';
import { Attendee } from '../../net/entities/attendee.entity';
import { findProvince } from '../../qth/utils/location.util';
import { istanbulParts } from '../../shared/utils/istanbul-date.util';
import {
  attendanceHeatmap,
  BranchNet,
  inactiveMembers,
  participationTrend,
  rankParticipants,
} from '../utils/branch-stats.util';

const TOP_LIMIT = 5;

@Injectable()
export class BranchStatsService {
  constructor(
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
  ) {}

  async getCommunityStats(branchId: string, userId: string) {
    const [nets, members] = await this.load(branchId);
    const now = new Date();
    const year = istanbulParts(now).year;
    const yearNets = nets.filter(
      (n) => istanbulParts(n.startedAt).year === year,
    );
    const memberIds = new Set(members.map((m) => m.operatorId));

    const provinces = new Map<string, number>();
    for (const row of yearNets.flatMap((n) => n.attendees)) {
      if (!memberIds.has(row.operator?.id) || !row.city) continue;
      if (row.country && row.country !== 'Türkiye') continue;
      const province = findProvince(row.city)?.name;
      if (province) {
        provinces.set(province, (provinces.get(province) ?? 0) + 1);
      }
    }

    const ranked = rankParticipants(
      members.map((m) => ({
        operatorId: m.operatorId,
        callSign: m.operator.callSign,
      })),
      yearNets,
    );
    const mine = members.find((m) => m.operator.user?.id === userId);
    const me = ranked.find((r) => r.operatorId === mine?.operatorId);

    return {
      ...participationTrend(nets, now),
      provinces: [...provinces]
        .map(([province, count]) => ({ province, count }))
        .sort((a, b) => b.count - a.count),
      heatmap: attendanceHeatmap(nets, now),
      top: ranked.filter((r) => r.count > 0).slice(0, TOP_LIMIT),
      me: me ? { rank: me.rank, callSign: me.callSign, count: me.count } : null,
    };
  }

  async getInactiveMembers(branchId: string) {
    const [nets, members] = await this.load(branchId);
    const candidates = members.map((m) => ({
      operatorId: m.operatorId,
      callSign: m.operator.callSign,
      fullName: m.operator.fullName || null,
      memberSince: m.processedAt ?? m.createdAt,
    }));
    return inactiveMembers(candidates, nets, new Date()).map(
      ({ member, last }) => ({
        operatorId: member.operatorId,
        callSign: member.callSign,
        fullName: member.fullName,
        lastParticipation: last,
      }),
    );
  }

  /** Completed çevrims of the branch and its approved memberships. */
  private async load(branchId: string) {
    const exists = await this.branchRepository.count({
      where: { id: branchId },
    });
    if (!exists) throw new NotFoundException('error.notFound');

    const [nets, members] = await Promise.all([
      this.netRepository.find({
        where: {
          branchId,
          startedAt: Not(IsNull()),
          endedAt: Not(IsNull()),
        },
        relations: { operator: true, attendees: { operator: true } },
      }),
      this.membershipRepository.find({
        where: { branchId, status: MembershipStatus.APPROVED },
        relations: { operator: { user: true } },
      }),
    ]);
    return [nets.map((net) => this.toBranchNet(net)), members] as const;
  }

  private toBranchNet(net: Net): BranchNet & { attendees: Attendee[] } {
    return {
      startedAt: net.startedAt,
      attendees: net.attendees,
      attendeeCount: net.attendees.length,
      participantIds: new Set(
        [net.operator?.id, ...net.attendees.map((a) => a.operator?.id)].filter(
          Boolean,
        ),
      ),
    };
  }
}
