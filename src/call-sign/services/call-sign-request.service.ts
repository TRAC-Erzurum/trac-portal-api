import {
  BadRequestException,
  Injectable,
  NotFoundException,
  forwardRef,
  Inject,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, IsNull, Not, Repository } from 'typeorm';
import { CallSignRequest } from '../entities/call-sign-request.entity';
import { OperatorCallSign } from '../../operator/entities/operator-call-sign.entity';
import { Operator } from '../../operator/entities/operator.entity';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { MembershipStatus } from '../../branch/enums/membership-status.enum';
import { MembershipService } from '../../branch/services/membership.service';
import { Attendee } from '../../net/entities/attendee.entity';
import { Net } from '../../net/entities/net.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { Equipment } from '../../inventory/entities/equipment.entity';
import { UserService } from '../../user/services/user.service';
import { GlobalRole } from '../../auth/enums/role.enum';
import {
  CallSignRequestStatus,
  CallSignRequestType,
} from '../enums/call-sign-request.enum';

export interface CallSignPeriodDto {
  callSign: string;
  validFrom: string | null;
  validTo: string | null;
}

export interface CallSignRequestDto {
  id: string;
  type: CallSignRequestType;
  status: CallSignRequestStatus;
  callSign: string;
  validFrom: string | null;
  validTo: string | null;
  rejectionReason: string | null;
  createdAt: Date;
  processedAt: Date | null;
}

const REQUEST_LIST_LIMIT = 10;

@Injectable()
export class CallSignRequestService {
  constructor(
    @InjectRepository(CallSignRequest)
    private readonly requestRepository: Repository<CallSignRequest>,
    @InjectRepository(OperatorCallSign)
    private readonly periodRepository: Repository<OperatorCallSign>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(NetScheduler)
    private readonly netSchedulerRepository: Repository<NetScheduler>,
    @InjectRepository(Equipment)
    private readonly equipmentRepository: Repository<Equipment>,
    private readonly dataSource: DataSource,
    @Inject(forwardRef(() => MembershipService))
    private readonly membershipService: MembershipService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
  ) {}

  /**
   * Called right after an operator is linked to a user (D12). The operator is
   * not verified until a registration request is approved.
   */
  async createRegistration(
    operatorId: string,
    userId: string,
    callSign: string,
  ): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        Operator,
        { id: operatorId },
        { callSignVerified: false },
      );

      const existing = await manager.findOne(OperatorCallSign, {
        where: { operatorId, callSign, validFrom: IsNull(), validTo: IsNull() },
      });
      if (!existing) {
        await manager.insert(OperatorCallSign, {
          operatorId,
          callSign,
          validFrom: null,
          validTo: null,
        });
      }

      await manager.insert(CallSignRequest, {
        type: CallSignRequestType.REGISTRATION,
        status: CallSignRequestStatus.PENDING,
        userId,
        operatorId,
        callSign,
        validFrom: null,
        validTo: null,
      });
    });
  }

  /** Periods of the user's operator (newest first) and the 10 newest requests. */
  async listForUser(userId: string): Promise<{
    periods: CallSignPeriodDto[];
    requests: CallSignRequestDto[];
  }> {
    const operator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
      select: { id: true },
    });
    const periods = operator
      ? await this.periodRepository.find({ where: { operatorId: operator.id } })
      : [];
    const requests = await this.requestRepository.find({
      where: { userId },
      order: { createdAt: 'DESC' },
      take: REQUEST_LIST_LIMIT,
    });
    return {
      periods: sortPeriods(periods).map(toPeriodDto),
      requests: requests.map(toRequestDto),
    };
  }

  /** Ended periods only (`validTo` set), newest first. Public profile (D17). */
  async listEndedPeriods(operatorId: string): Promise<CallSignPeriodDto[]> {
    const periods = await this.periodRepository.find({
      where: { operatorId, validTo: Not(IsNull()) },
    });
    return sortPeriods(periods).map(toPeriodDto);
  }

  /** Requests the caller may see and decide on (D9), with list data. */
  async listForApprover(userId: string) {
    const requests = await this.scopedPendingRequests(userId);
    return Promise.all(requests.map((r) => this.toAdminItem(r)));
  }

  async countForApprover(userId: string): Promise<number> {
    return (await this.scopedPendingRequests(userId)).length;
  }

  /** Approve a request (registration only for now). */
  async approve(actorUserId: string, id: string): Promise<CallSignRequestDto> {
    const request = await this.findInScope(actorUserId, id);
    this.assertPending(request);
    if (
      request.type !== CallSignRequestType.REGISTRATION ||
      !request.operatorId
    ) {
      throw new BadRequestException('error.callSignRequestNotPending');
    }
    const operatorId = request.operatorId;
    const processedBy = await this.actorEmail(actorUserId);

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        Operator,
        { id: operatorId },
        { callSignVerified: true },
      );
      await manager.update(
        CallSignRequest,
        { id: request.id },
        {
          status: CallSignRequestStatus.APPROVED,
          processedBy,
          processedAt: new Date(),
        },
      );
    });
    return toRequestDto(await this.requestRepository.findOneByOrFail({ id }));
  }

  /**
   * Reject a request. A rejected registration removes the user's call sign
   * (D12): the period and memberships go, the operator is unlinked, and it is
   * deleted when nothing references it.
   */
  async reject(
    actorUserId: string,
    id: string,
    reason?: string,
  ): Promise<CallSignRequestDto> {
    const request = await this.findInScope(actorUserId, id);
    this.assertPending(request);
    const processedBy = await this.actorEmail(actorUserId);

    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CallSignRequest,
        { id: request.id },
        {
          status: CallSignRequestStatus.REJECTED,
          processedBy,
          processedAt: new Date(),
          rejectionReason: reason?.trim() || null,
        },
      );

      if (
        request.type !== CallSignRequestType.REGISTRATION ||
        !request.operatorId
      ) {
        return;
      }
      const operatorId = request.operatorId;

      await manager.delete(OperatorCallSign, {
        operatorId,
        callSign: request.callSign,
        validFrom: IsNull(),
        validTo: IsNull(),
      });
      await manager.delete(OperatorBranchMembership, { operatorId });
      await manager.update(
        Operator,
        { id: operatorId },
        {
          user: null,
          callSignVerified: true,
        },
      );

      const referenced =
        (await manager.count(Attendee, {
          where: { operator: { id: operatorId } },
        })) +
        (await manager.count(Net, {
          where: { operator: { id: operatorId } },
        })) +
        (await manager.count(NetScheduler, { where: { operatorId } })) +
        (await manager.count(Equipment, { where: { operatorId } }));
      if (referenced === 0) {
        await manager.delete(Operator, { id: operatorId });
      }
    });

    if (request.type === CallSignRequestType.REGISTRATION) {
      await this.userService.syncRoleColumn(request.userId);
    }
    return toRequestDto(await this.requestRepository.findOneByOrFail({ id }));
  }

  private async findInScope(
    actorUserId: string,
    id: string,
  ): Promise<CallSignRequest> {
    const request = await this.requestRepository.findOne({ where: { id } });
    if (!request) throw new NotFoundException('error.notFound');
    const visible = await this.filterInScope(actorUserId, [request]);
    if (visible.length === 0) throw new NotFoundException('error.notFound');
    return request;
  }

  private assertPending(request: CallSignRequest): void {
    if (request.status !== CallSignRequestStatus.PENDING) {
      throw new BadRequestException('error.callSignRequestNotPending');
    }
  }

  private async scopedPendingRequests(
    userId: string,
  ): Promise<CallSignRequest[]> {
    const pending = await this.requestRepository.find({
      where: { status: CallSignRequestStatus.PENDING },
      relations: { user: true, operator: true },
      order: { createdAt: 'ASC' },
    });
    return this.filterInScope(userId, pending);
  }

  /**
   * D9: a super admin sees everything. Otherwise the caller must be an approved
   * ADMIN or PRESIDENT in a branch where the requester's operator has a pending
   * or approved membership. Requests without an operator are super-admin only.
   */
  private async filterInScope(
    actorUserId: string,
    requests: CallSignRequest[],
  ): Promise<CallSignRequest[]> {
    const role = await this.userService.getEffectiveRole(actorUserId);
    if (role === GlobalRole.SUPER_ADMIN) return requests;

    const adminBranchIds = new Set(
      await this.membershipService.getAdminBranchIdsForUser(actorUserId),
    );
    if (adminBranchIds.size === 0) return [];

    const operatorIds = [
      ...new Set(
        requests.map((r) => r.operatorId).filter((v): v is string => !!v),
      ),
    ];
    if (operatorIds.length === 0) return [];

    const memberships = await this.membershipRepository.find({
      where: {
        operatorId: In(operatorIds),
        status: In([MembershipStatus.PENDING, MembershipStatus.APPROVED]),
      },
      select: { operatorId: true, branchId: true },
    });
    const allowedOperators = new Set(
      memberships
        .filter((m) => adminBranchIds.has(m.branchId))
        .map((m) => m.operatorId),
    );
    return requests.filter(
      (r) => !!r.operatorId && allowedOperators.has(r.operatorId),
    );
  }

  private async toAdminItem(request: CallSignRequest) {
    const operatorId = request.operatorId;
    const recordCount = operatorId
      ? (await this.attendeeRepository.count({
          where: { operator: { id: operatorId } },
        })) +
        (await this.netRepository.count({
          where: { operator: { id: operatorId } },
        }))
      : 0;
    return {
      ...toRequestDto(request),
      user: {
        id: request.user.id,
        fullName: request.user.fullName,
        email: request.user.email,
      },
      currentCallSign: request.operator?.callSign ?? null,
      recordCount,
      conflict: false,
      incomingDmrId: null,
    };
  }

  private async actorEmail(userId: string): Promise<string> {
    const user = await this.userService.findOne(userId);
    return user.email;
  }
}

function sortPeriods(periods: OperatorCallSign[]): OperatorCallSign[] {
  // Open periods first, then by validTo descending (newest first).
  return [...periods].sort((a, b) => {
    if (a.validTo === null && b.validTo !== null) return -1;
    if (a.validTo !== null && b.validTo === null) return 1;
    return (b.validTo ?? '').localeCompare(a.validTo ?? '');
  });
}

function toPeriodDto(p: OperatorCallSign): CallSignPeriodDto {
  return { callSign: p.callSign, validFrom: p.validFrom, validTo: p.validTo };
}

export function toRequestDto(r: CallSignRequest): CallSignRequestDto {
  return {
    id: r.id,
    type: r.type,
    status: r.status,
    callSign: r.callSign,
    validFrom: r.validFrom,
    validTo: r.validTo,
    rejectionReason: r.rejectionReason,
    createdAt: r.createdAt,
    processedAt: r.processedAt,
  };
}
