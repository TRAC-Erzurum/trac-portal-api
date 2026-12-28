import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  forwardRef,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  DataSource,
  EntityManager,
  In,
  IsNull,
  Not,
  QueryFailedError,
  Repository,
} from 'typeorm';
import { CallSignRequest } from '../entities/call-sign-request.entity';
import { OperatorCallSign } from '../../operator/entities/operator-call-sign.entity';
import { Operator } from '../../operator/entities/operator.entity';
import {
  CallSignPeriodRange,
  periodsOverlap,
  todayIstanbul,
} from '../../operator/utils/call-sign-period.util';
import { OperatorBranchMembership } from '../../branch/entities/operator-branch-membership.entity';
import { BranchCallSign } from '../../branch/entities/branch-call-sign.entity';
import { MembershipStatus } from '../../branch/enums/membership-status.enum';
import { MembershipService } from '../../branch/services/membership.service';
import { Attendee } from '../../net/entities/attendee.entity';
import { Net } from '../../net/entities/net.entity';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { Equipment } from '../../inventory/entities/equipment.entity';
import { UserService } from '../../user/services/user.service';
import { GlobalRole } from '../../auth/enums/role.enum';
import {
  isValidCallSignFormat,
  normalizePlainCallSign,
} from '../../shared/utils/call-sign.util';
import {
  CallSignRequestStatus,
  CallSignRequestType,
} from '../enums/call-sign-request.enum';
import {
  checkCallSignRequestDates,
  dayAfter,
} from '../utils/call-sign-request.util';
import { CallSignTransferService } from './call-sign-transfer.service';
import { CreateCallSignRequestDto } from '../dto/create-call-sign-request.dto';
import { CallSignPreviewQueryDto } from '../dto/call-sign-preview-query.dto';
import { BranchCommunicationChannel } from '../../communication-channel/entities/branch-communication-channel.entity';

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
const OPEN_START = '0001-01-01';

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
    @InjectRepository(BranchCallSign)
    private readonly branchCallSignRepository: Repository<BranchCallSign>,
    private readonly dataSource: DataSource,
    @Inject(forwardRef(() => MembershipService))
    private readonly membershipService: MembershipService,
    @Inject(forwardRef(() => UserService))
    private readonly userService: UserService,
    private readonly transfer: CallSignTransferService,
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
        where: { operatorId, callSign, validTo: IsNull() },
      });
      // D4: periods of other operators for this call sign never overlap. An
      // open period of another operator is refused by the linked unique index,
      // so it is not expected here; no overlapping period is written then.
      const others = await manager.find(OperatorCallSign, {
        where: { callSign, operatorId: Not(operatorId) },
      });
      const hasOpenOther = others.some((p) => p.validTo === null);
      if (!existing && !hasOpenOther) {
        const closedEnds = others
          .map((p) => p.validTo)
          .filter((v): v is string => v !== null)
          .sort();
        await manager.insert(OperatorCallSign, {
          operatorId,
          callSign,
          validFrom: closedEnds.length
            ? dayAfter(closedEnds[closedEnds.length - 1])
            : null,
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

  /** D16/D10 preview for the renewal or historical form (contract shape). */
  async preview(userId: string, query: CallSignPreviewQueryDto) {
    const operator = await this.requireOperator(userId);
    const callSign = normalizePlainCallSign(query.callSign);
    const to =
      query.type === CallSignRequestType.HISTORICAL ? (query.to ?? null) : null;
    const unlinked = await this.findUnlinked(callSign);

    const dates = unlinked ? await this.recordDates(unlinked.id) : [];
    const inRange = dates.filter((d) => inDateRange(d, query.from, to));
    return {
      recordCount: inRange.length,
      firstDate: dates.length ? [...dates].sort()[0] : null,
      lastDate: dates.length ? ([...dates].sort().pop() ?? null) : null,
      conflict: await this.computeConflict(
        callSign,
        query.from,
        to,
        operator.id,
      ),
    };
  }

  /**
   * Creates a renewal or historical request. Refused with a key when the call
   * sign is not plain, belongs to a branch, is already the person's, the dates
   * are wrong, or the person already has a pending request.
   */
  async create(
    userId: string,
    dto: CreateCallSignRequestDto,
  ): Promise<CallSignRequestDto> {
    const operator = await this.requireOperator(userId);
    const callSign = normalizePlainCallSign(dto.callSign);
    if (!isValidCallSignFormat(callSign, { allowSlashes: false })) {
      throw new BadRequestException('error.callSignPlainOnly');
    }
    if (await this.branchCallSignRepository.exists({ where: { callSign } })) {
      throw new BadRequestException('error.callSignUsedByBranch');
    }

    const periods = await this.periodRepository.find({
      where: { operatorId: operator.id },
    });
    if (
      operator.callSign === callSign ||
      periods.some((p) => p.callSign === callSign)
    ) {
      throw new BadRequestException('error.callSignAlreadyOwned');
    }
    const pending = await this.requestRepository.exists({
      where: { userId, status: CallSignRequestStatus.PENDING },
    });
    if (pending) {
      throw new BadRequestException('error.callSignRequestPending');
    }

    const isRenewal = dto.type === CallSignRequestType.RENEWAL;
    const dates = isRenewal
      ? {
          oldValidTo: dto.oldValidTo,
          newValidFrom: dto.newValidFrom,
        }
      : { validFrom: dto.validFrom, validTo: dto.validTo };
    const error = checkCallSignRequestDates(
      dto.type as CallSignRequestType.RENEWAL | CallSignRequestType.HISTORICAL,
      dates,
      {
        today: todayIstanbul(),
        current: periods.find((p) => p.validTo === null) ?? null,
        ownHistorical: periods.filter((p) => p.validTo !== null),
      },
    );
    if (error) {
      throw new BadRequestException(error);
    }

    try {
      const saved = await this.requestRepository.save(
        this.requestRepository.create({
          type: dto.type,
          status: CallSignRequestStatus.PENDING,
          userId,
          operatorId: operator.id,
          callSign,
          validFrom: isRenewal ? dto.newValidFrom : dto.validFrom,
          validTo: isRenewal ? dto.oldValidTo : dto.validTo,
        }),
      );
      return toRequestDto(saved);
    } catch (err) {
      // Two concurrent submits: the partial unique index keeps one pending row.
      if (
        err instanceof QueryFailedError &&
        (err.driverError as { code?: string })?.code === '23505'
      ) {
        throw new BadRequestException('error.callSignRequestPending');
      }
      throw err;
    }
  }

  /** Cancels the user's own pending renewal or historical request. */
  async cancel(userId: string, id: string): Promise<CallSignRequestDto> {
    await this.dataSource.transaction(async (manager) => {
      const request = await this.lockPendingRequest(manager, id, userId);
      if (!request || request.type === CallSignRequestType.REGISTRATION) {
        throw new NotFoundException('error.notFound');
      }
      await manager.update(
        CallSignRequest,
        { id: request.id },
        { status: CallSignRequestStatus.CANCELLED },
      );
    });
    return toRequestDto(await this.requestRepository.findOneByOrFail({ id }));
  }

  /** Requests the caller may see and decide on (D9), with list data. */
  async listForApprover(userId: string) {
    const requests = await this.scopedPendingRequests(userId);
    return Promise.all(requests.map((r) => this.toAdminItem(r)));
  }

  async countForApprover(userId: string): Promise<number> {
    return (await this.scopedPendingRequests(userId)).length;
  }

  /**
   * Approve. Conflict is checked again inside the transaction, under the call
   * sign locks (D11). A conflicting request can only be rejected.
   */
  async approve(actorUserId: string, id: string): Promise<CallSignRequestDto> {
    const request = await this.findInScope(actorUserId, id);
    this.assertPending(request);
    if (!request.operatorId) {
      throw new NotFoundException('error.notFound');
    }
    const operatorId = request.operatorId;
    const processedBy = await this.actorEmail(actorUserId);

    await this.dataSource.transaction(async (manager) => {
      // The row lock serializes concurrent decisions on the same request.
      const locked = await this.lockPendingRequest(manager, id);
      if (!locked) {
        throw new BadRequestException('error.callSignRequestNotPending');
      }

      if (locked.type === CallSignRequestType.REGISTRATION) {
        await manager.update(
          Operator,
          { id: operatorId },
          { callSignVerified: true },
        );
      } else {
        // Read the person after the request lock; lock the call signs it
        // holds, then read again so the values used are current.
        const before = await manager.findOneOrFail(Operator, {
          where: { id: operatorId },
        });
        await this.transfer.lockCallSigns(manager, [
          locked.callSign,
          before.callSign,
        ]);
        const person = await manager.findOneOrFail(Operator, {
          where: { id: operatorId },
        });
        const range = this.rangeOf(locked);
        if (
          await this.computeConflict(
            locked.callSign,
            range.from,
            range.to,
            operatorId,
            manager,
          )
        ) {
          throw new ConflictException('error.callSignRequestConflict');
        }
        if (locked.type === CallSignRequestType.RENEWAL) {
          await this.transfer.approveRenewal(manager, locked, person);
        } else {
          await this.transfer.approveHistorical(manager, locked, person);
        }
      }

      await manager.update(
        CallSignRequest,
        { id: locked.id },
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
      const locked = await this.lockPendingRequest(manager, id);
      if (!locked) {
        throw new BadRequestException('error.callSignRequestNotPending');
      }
      await manager.update(
        CallSignRequest,
        { id: locked.id },
        {
          status: CallSignRequestStatus.REJECTED,
          processedBy,
          processedAt: new Date(),
          rejectionReason: reason?.trim() || null,
        },
      );

      if (
        locked.type !== CallSignRequestType.REGISTRATION ||
        !locked.operatorId
      ) {
        return;
      }
      const operatorId = locked.operatorId;

      await manager.delete(OperatorCallSign, {
        operatorId,
        callSign: locked.callSign,
        validTo: IsNull(),
      });
      await manager.delete(OperatorBranchMembership, { operatorId });
      // Personal stations belong to the unlinked account.
      await manager.delete(BranchCommunicationChannel, {
        ownerOperatorId: operatorId,
      });

      // Another unlinked operator with this call sign (created while the request
      // was pending, for dates the registration period does not cover) would
      // clash with the unlink below (UQ_operators_callSign_unlinked). Merge it
      // into the rejected operator first, then unlink.
      const duplicate = await this.transfer.findUnlinked(
        manager,
        locked.callSign,
      );
      if (duplicate) {
        const rejected = await manager.findOneOrFail(Operator, {
          where: { id: operatorId },
        });
        await this.transfer.transferRecords(
          manager,
          duplicate,
          rejected,
          { from: OPEN_START, to: null },
          true,
        );
      }

      await manager.update(
        Operator,
        { id: operatorId },
        {
          user: null,
          callSignVerified: false,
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

  /**
   * D11: another operator has a period for the call sign that overlaps the
   * range. A null `to` means open-ended.
   */
  async computeConflict(
    callSign: string,
    from: string,
    to: string | null,
    operatorId: string,
    manager: EntityManager = this.dataSource.manager,
  ): Promise<boolean> {
    const periods = await manager.find(OperatorCallSign, {
      where: { callSign, operatorId: Not(operatorId) },
    });
    const range: CallSignPeriodRange = { validFrom: from, validTo: to };
    return periods.some((p) => periodsOverlap(range, p));
  }

  private rangeOf(request: CallSignRequest): {
    from: string;
    to: string | null;
  } {
    if (request.type === CallSignRequestType.RENEWAL) {
      return { from: request.validFrom, to: null };
    }
    return { from: request.validFrom, to: request.validTo };
  }

  /** Reference days of all attendees and managed nets of an operator (D2). */
  private async recordDates(operatorId: string): Promise<string[]> {
    const rows: Array<{ d: string }> = await this.dataSource.query(
      `SELECT ((COALESCE(n."startedAt" AT TIME ZONE 'UTC', n."scheduledAt", n."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul')::date)::text AS d
         FROM "attendees" a JOIN "nets" n ON n."id" = a."netId" WHERE a."operatorId" = $1
       UNION ALL
       SELECT ((COALESCE(n."startedAt" AT TIME ZONE 'UTC', n."scheduledAt", n."createdAt" AT TIME ZONE 'UTC') AT TIME ZONE 'Europe/Istanbul')::date)::text AS d
         FROM "nets" n WHERE n."operatorId" = $1`,
      [operatorId],
    );
    return rows.map((r) => r.d);
  }

  private async findUnlinked(callSign: string): Promise<Operator | null> {
    return this.operatorRepository
      .createQueryBuilder('o')
      .where('o.callSign = :callSign', { callSign })
      .andWhere('o.userId IS NULL')
      .getOne();
  }

  private async requireOperator(userId: string): Promise<Operator> {
    const operator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!operator) throw new NotFoundException('error.notFound');
    return operator;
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

  /**
   * Locks the request row for the rest of the transaction. Returns it when it
   * is still pending (and, when `userId` is given, owned by that user).
   */
  private async lockPendingRequest(
    manager: EntityManager,
    id: string,
    userId?: string,
  ): Promise<CallSignRequest | null> {
    const request = await manager.findOne(CallSignRequest, {
      where: userId ? { id, userId } : { id },
      lock: { mode: 'pessimistic_write' },
    });
    if (!request || request.status !== CallSignRequestStatus.PENDING) {
      return null;
    }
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
    const isRegistration = request.type === CallSignRequestType.REGISTRATION;
    const dates = request.operatorId
      ? await this.recordDates(request.operatorId)
      : [];
    let recordCount = dates.length;
    let conflict = false;
    let incomingDmrId: number | null = null;

    if (!isRegistration) {
      const range = this.rangeOf(request);
      const unlinked = await this.findUnlinked(request.callSign);
      const transferable = unlinked ? await this.recordDates(unlinked.id) : [];
      recordCount = transferable.filter((d) =>
        inDateRange(d, range.from, range.to),
      ).length;
      if (request.operatorId) {
        conflict = await this.computeConflict(
          request.callSign,
          range.from,
          range.to,
          request.operatorId,
        );
      }
      const personDmr = request.operator?.dmrId ?? null;
      if (unlinked?.dmrId && personDmr && unlinked.dmrId !== personDmr) {
        incomingDmrId = unlinked.dmrId;
      }
    }

    return {
      ...toRequestDto(request),
      user: {
        id: request.user.id,
        fullName: request.user.fullName,
        email: request.user.email,
      },
      currentCallSign: request.operator?.callSign ?? null,
      recordCount,
      conflict,
      incomingDmrId,
    };
  }

  private async actorEmail(userId: string): Promise<string> {
    const user = await this.userService.findOne(userId);
    return user.email;
  }
}

/** Inclusive range check on `YYYY-MM-DD` days. Null `to` is open-ended. */
function inDateRange(
  day: string,
  from: string | null | undefined,
  to: string | null,
): boolean {
  return (from ?? OPEN_START) <= day && (to === null || day <= to);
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
