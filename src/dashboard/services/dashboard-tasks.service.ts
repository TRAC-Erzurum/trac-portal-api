import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Between, IsNull, Repository } from 'typeorm';
import { Disaster } from '../../disaster/entities/disaster.entity';
import { DisasterMembership } from '../../disaster/entities/disaster-membership.entity';
import { DisasterRole } from '../../disaster/enums/disaster-role.enum';
import { DisasterMembershipStatus } from '../../disaster/enums/membership-status.enum';
import { ObservationType } from '../../disaster/enums/observation-type.enum';
import { Feedback } from '../../feedback/entities/feedback.entity';
import { FeedbackGithubStatus } from '../../feedback/enums/feedback-github-status.enum';
import { LogbookEntry } from '../../logbook/entities/logbook-entry.entity';
import { LogbookEntryStatus } from '../../logbook/enums/logbook-entry-status.enum';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { NetRecurrence } from '../../net-scheduler/enums/net-recurrence.enum';
import { Net } from '../../net/entities/net.entity';
import {
  addDaysToDateStr,
  classifyNetSchedulerStatus,
} from '../../net-scheduler/utils/net-scheduler-status.util';
import { PlanData, toPlanData } from '../../net-scheduler/utils/plan-data.util';
import { MembershipService } from '../../branch/services/membership.service';
import { CallSignRequestService } from '../../call-sign/services/call-sign-request.service';
import { CallSignRequestType } from '../../call-sign/enums/call-sign-request.enum';
import { AuthService } from '../../auth/services/auth.service';
import { OperatorService } from '../../operator/services/operator.service';
import {
  BranchRole,
  effectiveRoleMeetsMinimum,
  GlobalRole,
  isLeadershipOrSuperEffective,
} from '../../auth/enums/role.enum';
import { istanbulDay } from '../../shared/utils/istanbul-date.util';
import { DashboardDisasterService } from './dashboard-disaster.service';
import {
  DashboardViewer,
  DashboardViewerService,
} from './dashboard-viewer.service';

export type TaskType =
  | 'resourceNeed'
  | 'membershipRequests'
  | 'callSignRequests'
  | 'passwordResetRequests'
  | 'feedbackFailed'
  | 'planEnding'
  | 'certificateReady'
  | 'qsoPending'
  | 'missingCallSign'
  | 'missingLocation'
  | 'missingEmergencyContact';

export interface Task {
  type: TaskType;
  group: 'leadership' | 'branch' | 'own' | 'setup';
  count?: number;
  since?: string;
  targetId?: string;
  name?: string;
  plan?: PlanData | null;
  callSign?: string;
  requestType?: 'registration' | 'renewal' | 'historical';
  date?: string;
}

const PLAN_ENDING_DAYS = 14;
const CERTIFICATE_DAYS = 14;

const oldest = (dates: Date[]): string =>
  new Date(Math.min(...dates.map((d) => d.getTime()))).toISOString();

/** A counted row of requests, or nothing when the list is empty. */
function requestTask(type: TaskType, requests: { createdAt: Date }[]): Task[] {
  if (requests.length === 0) return [];
  return [
    {
      type,
      group: 'leadership',
      count: requests.length,
      since: oldest(requests.map((r) => r.createdAt)),
    },
  ];
}

/**
 * Every item is computed only within what the viewer may already see and act
 * on; each source is queried only for viewers who hold that permission.
 */
@Injectable()
export class DashboardTasksService {
  constructor(
    @InjectRepository(Disaster)
    private readonly disasterRepository: Repository<Disaster>,
    @InjectRepository(DisasterMembership)
    private readonly disasterMembershipRepository: Repository<DisasterMembership>,
    @InjectRepository(Feedback)
    private readonly feedbackRepository: Repository<Feedback>,
    @InjectRepository(LogbookEntry)
    private readonly logbookRepository: Repository<LogbookEntry>,
    @InjectRepository(NetScheduler)
    private readonly schedulerRepository: Repository<NetScheduler>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    private readonly viewerService: DashboardViewerService,
    private readonly disasterService: DashboardDisasterService,
    private readonly membershipService: MembershipService,
    private readonly callSignRequestService: CallSignRequestService,
    private readonly authService: AuthService,
    private readonly operatorService: OperatorService,
  ) {}

  async getTasks(userId: string): Promise<{ items: Task[] }> {
    const viewer = await this.viewerService.load(userId);
    const items = [
      ...(await this.resourceNeeds(viewer)),
      ...(await this.requests(viewer)),
      ...(await this.failedFeedback(viewer)),
      ...(await this.endingPlans(viewer)),
      ...(await this.ownItems(viewer)),
    ];
    return { items };
  }

  private async resourceNeeds(viewer: DashboardViewer): Promise<Task[]> {
    let disasterIds: string[];
    if (viewer.role === GlobalRole.SUPER_ADMIN) {
      const disasters = await this.disasterRepository.find({
        where: { archivedAt: IsNull() },
      });
      disasterIds = disasters.map((d) => d.id);
    } else {
      const memberships = await this.disasterMembershipRepository.find({
        where: {
          userId: viewer.userId,
          role: DisasterRole.ADMIN,
          status: DisasterMembershipStatus.APPROVED,
        },
        relations: { disaster: true },
      });
      disasterIds = memberships
        .filter((m) => !m.disaster.archivedAt)
        .map((m) => m.disasterId);
    }

    const open = await this.disasterService.findOpenRecords(disasterIds);
    return disasterIds.flatMap((disasterId) => {
      const needs = open.filter(
        (o) =>
          o.disasterId === disasterId &&
          o.type === ObservationType.RESOURCE_NEED,
      );
      if (needs.length === 0) return [];
      return [
        {
          type: 'resourceNeed' as const,
          group: 'leadership' as const,
          count: needs.length,
          since: oldest(needs.map((o) => o.eventTime)),
          targetId: disasterId,
        },
      ];
    });
  }

  private async requests(viewer: DashboardViewer): Promise<Task[]> {
    if (!isLeadershipOrSuperEffective(viewer.role)) return [];
    const [memberships, callSigns, passwordResets] = await Promise.all([
      this.membershipService.getPendingRequestsForAdmin(viewer.userId),
      this.callSignRequestService.listForApprover(viewer.userId),
      this.authService.getPendingPasswordResetRequests(viewer.userId),
    ]);

    const callSignTasks = requestTask('callSignRequests', callSigns);
    if (callSigns.length === 1) {
      callSignTasks[0].callSign = callSigns[0].callSign;
      callSignTasks[0].requestType = {
        [CallSignRequestType.REGISTRATION]: 'registration' as const,
        [CallSignRequestType.RENEWAL]: 'renewal' as const,
        [CallSignRequestType.HISTORICAL]: 'historical' as const,
      }[callSigns[0].type];
    }

    return [
      ...requestTask(
        'membershipRequests',
        memberships.branches.flatMap((b) => b.pendingMemberships),
      ),
      ...callSignTasks,
      ...requestTask('passwordResetRequests', passwordResets),
    ];
  }

  private async failedFeedback(viewer: DashboardViewer): Promise<Task[]> {
    if (viewer.role !== GlobalRole.SUPER_ADMIN) return [];
    const count = await this.feedbackRepository.count({
      where: { githubStatus: FeedbackGithubStatus.FAILED },
    });
    return count
      ? [{ type: 'feedbackFailed', group: 'leadership', count }]
      : [];
  }

  private async endingPlans(viewer: DashboardViewer): Promise<Task[]> {
    if (!effectiveRoleMeetsMinimum(viewer.role, BranchRole.MEMBER)) return [];
    const today = istanbulDay(new Date());
    const schedulers = await this.schedulerRepository.find({
      where: {
        isActive: true,
        endDate: Between(today, addDaysToDateStr(today, PLAN_ENDING_DAYS)),
      },
      relations: { branch: true, branchCallSign: true, operator: true },
      order: { endDate: 'ASC' },
    });

    const tasks: Task[] = [];
    for (const scheduler of schedulers) {
      const allowed =
        scheduler.operatorId === viewer.operator?.id ||
        (await this.viewerService.canLeadBranch(viewer, scheduler.branchId));
      if (!allowed) continue;
      const hasNet =
        scheduler.recurrence === NetRecurrence.ONE_TIME &&
        (await this.netRepository.exists({
          where: { schedulerId: scheduler.id },
        }));
      if (classifyNetSchedulerStatus(scheduler, hasNet, today) !== 'active') {
        continue;
      }
      tasks.push({
        type: 'planEnding',
        group: 'branch',
        targetId: scheduler.id,
        name: scheduler.name,
        plan: toPlanData(scheduler),
        date: scheduler.endDate,
      });
    }
    return tasks;
  }

  /** The viewer's own certificate, logbook and profile rows. */
  private async ownItems(viewer: DashboardViewer): Promise<Task[]> {
    const { operator, role, user } = viewer;
    const isGuest = role === GlobalRole.GUEST;
    const group = isGuest || !operator ? 'setup' : 'own';
    const volunteer = effectiveRoleMeetsMinimum(role, BranchRole.VOLUNTEER);
    const tasks: Task[] = [];

    if (operator && volunteer) {
      const [newest] = await this.operatorService.getCertificates(operator.id);
      const from = addDaysToDateStr(istanbulDay(new Date()), -CERTIFICATE_DAYS);
      if (newest?.netDate && istanbulDay(new Date(newest.netDate)) >= from) {
        tasks.push({
          type: 'certificateReady',
          group,
          targetId: newest.attendeeId,
          name: newest.netName,
          date: newest.netDate,
        });
      }
    }

    if (operator) {
      const [first, count] = await this.logbookRepository.findAndCount({
        where: {
          operatorId: operator.id,
          status: LogbookEntryStatus.UNCONFIRMED,
        },
        order: { qsoAt: 'ASC' },
        take: 1,
      });
      if (count) {
        tasks.push({
          type: 'qsoPending',
          group,
          count,
          since: first[0].qsoAt.toISOString(),
        });
      }
    } else {
      tasks.push({ type: 'missingCallSign', group });
    }

    if (operator && !operator.city && !operator.gridSquare) {
      tasks.push({ type: 'missingLocation', group });
    }
    if (volunteer && !user?.emergencyContacts?.length) {
      tasks.push({ type: 'missingEmergencyContact', group });
    }
    return tasks;
  }
}
