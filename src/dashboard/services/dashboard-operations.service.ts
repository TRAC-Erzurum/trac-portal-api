import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, IsNull, LessThan, Not, Repository } from 'typeorm';
import { Net } from '../../net/entities/net.entity';
import { Attendee } from '../../net/entities/attendee.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { NetRecurrence } from '../../net-scheduler/enums/net-recurrence.enum';
import { classifyNetSchedulerStatus } from '../../net-scheduler/utils/net-scheduler-status.util';
import { NetSchedulerService } from '../../net-scheduler/services/net-scheduler.service';
import { BranchCommunicationChannel } from '../../communication-channel/entities/branch-communication-channel.entity';
import { CommunicationChannelType } from '../../communication-channel/enums/communication-channel-type.enum';
import { istanbulDay } from '../../shared/utils/istanbul-date.util';
import {
  NetCandidate,
  NetState,
  netState,
  selectOperations,
} from '../utils/operations-selection.util';
import {
  DashboardViewer,
  DashboardViewerService,
} from './dashboard-viewer.service';

export interface OperationsChannel {
  kind: 'repeater' | 'simplex' | 'echolink' | 'aprs';
  location: string | null;
  frequency: string | null;
  offset: string | null;
  tone: string | null;
  mode: string | null;
  echolinkNode: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface FeaturedNet {
  state: NetState;
  netId: string | null;
  schedulerId: string | null;
  branchId: string;
  branchName: string;
  name: string;
  scheduledAt: string | null;
  startedAt: string | null;
  estimatedDurationMinutes: number | null;
  attendeeCount: number | null;
  manager: { operatorId: string; callSign: string } | null;
  isManager: boolean;
  canManage: boolean;
  stationCallSign: string | null;
  channels: OperationsChannel[];
  me: {
    position: number;
    readability: number | null;
    signalStrength: number | null;
  } | null;
  places: {
    country: string | null;
    city: string;
    district: string | null;
    count: number;
  }[];
}

export interface LastCompletedNet {
  netId: string;
  name: string;
  startedAt: string;
  branchId: string;
}

export interface OperationsResponse {
  serverTime: string;
  featured: FeaturedNet | null;
  upcoming: {
    netId: string | null;
    schedulerId: string | null;
    branchId: string;
    name: string;
    scheduledAt: string;
    state: NetState;
  }[];
  lastCompleted: LastCompletedNet | null;
}

export interface LastNetResponse extends LastCompletedNet {
  districtCount: number;
  firstTimerCount: number;
  canManage: boolean;
}

type Candidate = NetCandidate & { net?: Net; scheduler?: NetScheduler };

interface ChannelLink {
  isSimplexAdHoc: boolean;
  simplexFrequency: string | null;
  communicationChannel: BranchCommunicationChannel | null;
}

/** Same format as the channel list of the UI. */
function formatTone(
  ctcss: number | null,
  dcsCode: string | null,
  polarity: string | null,
): string | null {
  if (ctcss != null) return `${Number(ctcss)} Hz`;
  const code = dcsCode?.trim();
  if (!code) return null;
  const p = polarity?.trim().toUpperCase();
  return `D${code}${p === 'N' || p === 'I' ? p : ''}`;
}

const text = (value: unknown): string | null =>
  value == null || value === '' ? null : String(value);

const coordinate = (value: unknown): number | null =>
  value == null ? null : Number(value);

function toChannel(link: ChannelLink): OperationsChannel | null {
  const c = link.communicationChannel;
  const empty = {
    location: null,
    frequency: null,
    offset: null,
    tone: null,
    mode: null,
    echolinkNode: null,
    latitude: null,
    longitude: null,
  };
  if (link.isSimplexAdHoc || !c) {
    return link.simplexFrequency
      ? { ...empty, kind: 'simplex', frequency: link.simplexFrequency }
      : null;
  }
  const base = {
    ...empty,
    location: text(c.location),
    mode: text(c.repeaterMode),
    latitude: coordinate(c.latitude),
    longitude: coordinate(c.longitude),
  };
  if (c.type === CommunicationChannelType.ECHOLINK) {
    return { ...base, kind: 'echolink', echolinkNode: text(c.echolinkNode) };
  }
  if (c.type === CommunicationChannelType.APRS) {
    return { ...base, kind: 'aprs', frequency: text(c.aprsFrequency) };
  }
  return {
    ...base,
    kind: 'repeater',
    frequency: text(c.txFrequency),
    offset: text(c.offset),
    tone: formatTone(c.rxCtcssTone, c.rxDcsCode, c.rxDcsPolarity),
  };
}

@Injectable()
export class DashboardOperationsService {
  constructor(
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
    private readonly netSchedulerService: NetSchedulerService,
    private readonly viewerService: DashboardViewerService,
  ) {}

  async getOperations(userId: string): Promise<OperationsResponse> {
    const now = new Date();
    const viewer = await this.viewerService.load(userId);
    const empty = {
      serverTime: now.toISOString(),
      featured: null,
      upcoming: [],
      lastCompleted: null,
    };
    if (!viewer.operator || viewer.memberBranchIds.length === 0) return empty;

    const candidates = [
      ...(await this.netCandidates(viewer, istanbulDay(now))),
      ...(await this.planCandidates(viewer, istanbulDay(now))),
    ];
    const { featured, upcoming } = selectOperations(candidates, {
      userId,
      currentBranchId: viewer.user?.currentBranchId ?? null,
    });
    const last = await this.findLastCompleted(viewer.memberBranchIds);

    return {
      ...empty,
      featured: featured ? await this.describe(viewer, featured) : null,
      upcoming: upcoming.map((c) => ({
        netId: c.netId,
        schedulerId: c.schedulerId,
        branchId: c.branchId,
        name: c.name,
        scheduledAt: (c.scheduledAt ?? c.startedAt).toISOString(),
        state: c.state,
      })),
      lastCompleted: last && this.toLastCompleted(last),
    };
  }

  async getLastNet(userId: string): Promise<LastNetResponse | null> {
    const viewer = await this.viewerService.load(userId);
    const net = await this.findLastCompleted(viewer.memberBranchIds);
    if (!net) return null;

    const attendees = await this.attendeeRepository.find({
      where: { net: { id: net.id } },
      relations: { operator: true },
    });
    const districts = new Set(
      attendees
        .filter((a) => a.city && a.district)
        .map((a) => `${a.city}|${a.district}`),
    );

    return {
      ...this.toLastCompleted(net),
      districtCount: districts.size,
      firstTimerCount: await this.countFirstTimers(
        net,
        attendees.flatMap((a) => (a.operator ? [a.operator.id] : [])),
      ),
      canManage:
        net.operator.user?.id === userId ||
        (await this.viewerService.canLeadBranch(viewer, net.branchId)),
    };
  }

  /** Operators with no participation (attendee or manager) before this çevrim. */
  private async countFirstTimers(net: Net, ids: string[]): Promise<number> {
    const operatorIds = [...new Set(ids)];
    if (operatorIds.length === 0) return 0;
    const earlier = {
      startedAt: LessThan(net.startedAt),
      endedAt: Not(IsNull()),
    };
    const [attended, managed] = await Promise.all([
      this.attendeeRepository.find({
        where: { operator: { id: In(operatorIds) }, net: earlier },
        relations: { operator: true },
      }),
      this.netRepository.find({
        where: { operator: { id: In(operatorIds) }, ...earlier },
        relations: { operator: true },
      }),
    ]);
    const seen = new Set(
      [...attended, ...managed].map((row) => row.operator.id),
    );
    return operatorIds.filter((id) => !seen.has(id)).length;
  }

  private findLastCompleted(branchIds: string[]): Promise<Net | null> {
    if (branchIds.length === 0) return Promise.resolve(null);
    return this.netRepository.findOne({
      where: {
        branchId: In(branchIds),
        startedAt: Not(IsNull()),
        endedAt: Not(IsNull()),
      },
      relations: { operator: { user: true } },
      order: { startedAt: 'DESC' },
    });
  }

  private toLastCompleted(net: Net): LastCompletedNet {
    return {
      netId: net.id,
      name: net.name,
      startedAt: net.startedAt.toISOString(),
      branchId: net.branchId,
    };
  }

  private async netCandidates(
    viewer: DashboardViewer,
    today: string,
  ): Promise<Candidate[]> {
    const nets = await this.netRepository.find({
      where: [
        { branchId: In(viewer.memberBranchIds), endedAt: IsNull() },
        { operator: { user: { id: viewer.userId } }, endedAt: IsNull() },
      ],
      relations: {
        branch: true,
        operator: { user: true },
        communicationChannels: { communicationChannel: true },
      },
    });
    return nets.flatMap((net) => {
      const state = netState(net, today, istanbulDay);
      if (!state) return [];
      return [
        {
          state,
          netId: net.id,
          schedulerId: net.schedulerId ?? null,
          branchId: net.branchId,
          name: net.name,
          scheduledAt: net.scheduledAt ?? null,
          startedAt: net.startedAt ?? null,
          managerUserId: net.operator?.user?.id ?? null,
          net,
        },
      ];
    });
  }

  /** Occurrences of active plans that have no çevrim record yet. */
  private async planCandidates(
    viewer: DashboardViewer,
    today: string,
  ): Promise<Candidate[]> {
    const schedulers = await this.schedulerRepository.find({
      where: [
        { branchId: In(viewer.memberBranchIds), isActive: true },
        { operator: { user: { id: viewer.userId } }, isActive: true },
      ],
      relations: {
        branch: true,
        operator: { user: true },
        communicationChannels: { communicationChannel: true },
      },
    });

    const perPlan = await Promise.all(
      schedulers.map(async (scheduler) => {
        const hasNet =
          scheduler.recurrence === NetRecurrence.ONE_TIME &&
          (await this.netRepository.exists({
            where: { schedulerId: scheduler.id },
          }));
        if (classifyNetSchedulerStatus(scheduler, hasNet, today) !== 'active') {
          return [];
        }
        // The featured one plus two in the upcoming list.
        const occurrences = await this.netSchedulerService.getUpcomingNets(
          scheduler.id,
          3,
        );
        return occurrences.map((occurrence) => ({
          state: 'upcoming' as const,
          netId: null,
          schedulerId: scheduler.id,
          branchId: scheduler.branchId,
          name: occurrence.name,
          scheduledAt: new Date(occurrence.scheduledAt),
          startedAt: null,
          managerUserId: scheduler.operator?.user?.id ?? null,
          scheduler,
        }));
      }),
    );
    return perPlan.flat();
  }

  private async describe(
    viewer: DashboardViewer,
    candidate: Candidate,
  ): Promise<FeaturedNet> {
    const { net, scheduler } = candidate;
    const source = net ?? scheduler;
    const operator = source.operator;
    const isManager = candidate.managerUserId === viewer.userId;
    const attendees = net
      ? await this.attendeeRepository.find({
          where: { net: { id: net.id } },
          relations: { operator: true },
          order: { createdAt: 'ASC' },
        })
      : [];
    const mine = attendees.findIndex(
      (a) => a.operator?.id === viewer.operator.id,
    );
    const live = candidate.state === 'live';

    const places = new Map<string, FeaturedNet['places'][number]>();
    for (const a of live ? attendees : []) {
      if (!a.city) continue;
      const key = `${a.country ?? ''}|${a.city}|${a.district ?? ''}`;
      const place = places.get(key) ?? {
        country: a.country || null,
        city: a.city,
        district: a.district || null,
        count: 0,
      };
      place.count += 1;
      places.set(key, place);
    }

    return {
      state: candidate.state,
      netId: candidate.netId,
      schedulerId: candidate.schedulerId,
      branchId: candidate.branchId,
      branchName: source.branch.name,
      name: candidate.name,
      scheduledAt: candidate.scheduledAt?.toISOString() ?? null,
      startedAt: candidate.startedAt?.toISOString() ?? null,
      estimatedDurationMinutes: source.estimatedDurationMinutes ?? null,
      attendeeCount: live ? attendees.length : null,
      manager: operator
        ? {
            operatorId: operator.id,
            callSign: net?.operatorCallSign || operator.callSign,
          }
        : null,
      isManager,
      canManage:
        isManager ||
        (await this.viewerService.canLeadBranch(viewer, candidate.branchId)),
      stationCallSign: source.callSign ?? null,
      channels: (source.communicationChannels ?? []).flatMap((link) => {
        const channel = toChannel(link);
        return channel ? [channel] : [];
      }),
      me:
        mine < 0
          ? null
          : {
              position: mine + 1,
              readability: attendees[mine].readability ?? null,
              signalStrength: attendees[mine].signalStrength ?? null,
            },
      places: [...places.values()],
    };
  }
}
