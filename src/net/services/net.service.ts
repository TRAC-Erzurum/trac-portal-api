import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Net } from '../entities/net.entity';
import { Attendee } from '../entities/attendee.entity';
import { NetCommunicationChannel } from '../entities/net-communication-channel.entity';
import { Repository } from 'typeorm';
import { CreateNetDto } from '../dto/create-net.dto';
import { OperatorService } from '../../operator/services/operator.service';
import { UpdateNetDto } from '../dto/update-net.dto';
import {
  ActivityEvent,
  ACTIVITY_EVENT,
} from '../../activity/events/activity.events';
import {
  ActivityType,
  EntityType,
} from '../../activity/enums/activity-type.enum';
import { NetRecurrence } from '../../net-scheduler/enums/net-recurrence.enum';
import { NetScheduler } from '../../net-scheduler/entities/net-scheduler.entity';
import { BranchService } from '../../branch/services/branch.service';
import { MembershipService } from '../../branch/services/membership.service';
import { UserService } from '../../user/services/user.service';
import { GlobalRole, BranchRole } from '../../auth/enums/role.enum';
import { CertificateTemplateService } from '../../certificate-template/certificate-template.service';
import { normalizeTurkishSearchTerm } from '../../shared/utils/turkish-search.util';
import { resolveStationCallSign } from '../utils/resolve-station-call-sign';
import { LogbookMatchingService } from '../../logbook/services/logbook-matching.service';

@Injectable()
export class NetService {
  private readonly logger = new Logger(NetService.name);

  constructor(
    @InjectRepository(Net)
    private readonly netRepository: Repository<Net>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    private readonly membershipService: MembershipService,
    @InjectRepository(NetCommunicationChannel)
    private readonly netCommunicationChannelRepository: Repository<NetCommunicationChannel>,
    @InjectRepository(NetScheduler)
    private readonly netSchedulerRepository: Repository<NetScheduler>,
    private readonly operatorService: OperatorService,
    private readonly branchService: BranchService,
    private readonly userService: UserService,
    private readonly eventEmitter: EventEmitter2,
    private readonly certificateTemplateService: CertificateTemplateService,
    private readonly logbookMatchingService: LogbookMatchingService,
  ) {}

  async create(
    createNetDto: CreateNetDto,
    createdBy: string,
    actorCallSign: string,
    userId: string,
  ) {
    // Validate operator
    const operator = await this.operatorService.findOne(
      createNetDto.operatorId,
    );

    if (!operator) {
      throw new NotFoundException('Operator not found');
    }

    // Validate branch exists
    const branch = await this.branchService.findOne(createNetDto.branchId);
    if (!branch.isActive) {
      throw new BadRequestException('error.branchInactive');
    }

    // Check user is SUPER_ADMIN or has approved membership in branch
    const effectiveRole = await this.userService.getEffectiveRole(userId);
    if (effectiveRole !== GlobalRole.SUPER_ADMIN) {
      await this.userService.validateBranchMembership(
        userId,
        createNetDto.branchId,
      );
    }

    // Resolve station call sign: a branch call sign pick or a manual call sign.
    const resolvedCallSign = resolveStationCallSign({
      branchCallSignId: createNetDto.branchCallSignId,
      callSign: createNetDto.callSign,
      branch,
      mode: 'create',
    });

    // Validate at least one communication channel or simplex
    if (
      !createNetDto.communicationChannels ||
      createNetDto.communicationChannels.length === 0
    ) {
      throw new BadRequestException(
        'error.atLeastOneCommunicationChannelRequired',
      );
    }

    const hasCommunicationChannel = createNetDto.communicationChannels.some(
      (channel) => channel.communicationChannelId,
    );
    const hasSimplex = createNetDto.communicationChannels.some(
      (channel) => channel.isSimplexAdHoc && channel.simplexFrequency,
    );

    if (!hasCommunicationChannel && !hasSimplex) {
      throw new BadRequestException(
        'error.atLeastOneCommunicationChannelRequired',
      );
    }

    // Create net
    const net = new Net();
    net.name = createNetDto.name;
    net.operator = operator;
    net.operatorCallSign = operator.callSign;
    net.branchId = createNetDto.branchId;
    net.branchCallSignId = resolvedCallSign.branchCallSignId;
    net.callSign = resolvedCallSign.callSign;
    net.isActive = true;
    net.createdBy = createdBy;
    net.updatedBy = [];
    if (createNetDto.scheduledAt != null) {
      net.scheduledAt = new Date(createNetDto.scheduledAt);
    }
    if (createNetDto.estimatedDurationMinutes != null) {
      net.estimatedDurationMinutes = createNetDto.estimatedDurationMinutes;
    }
    if (createNetDto.schedulerId != null) {
      net.schedulerId = createNetDto.schedulerId;
    }
    if (createNetDto.certificateTemplateId !== undefined) {
      if (createNetDto.certificateTemplateId) {
        await this.certificateTemplateService.findOne(
          createNetDto.certificateTemplateId,
          createNetDto.branchId,
        );
        net.certificateTemplateId = createNetDto.certificateTemplateId;
      } else {
        net.certificateTemplateId = null;
      }
    }

    try {
      const saved = await this.netRepository.save(net);

      // Create net communication channel records
      const channelRecords = createNetDto.communicationChannels.map(
        (channelDto) => {
          const netChannel = new NetCommunicationChannel();
          netChannel.net = saved;
          netChannel.communicationChannelId =
            channelDto.communicationChannelId || null;
          netChannel.isSimplexAdHoc = channelDto.isSimplexAdHoc || false;
          netChannel.simplexFrequency = channelDto.simplexFrequency || null;
          netChannel.createdBy = createdBy;
          netChannel.updatedBy = [];
          return netChannel;
        },
      );

      await this.netCommunicationChannelRepository.save(channelRecords);

      this.eventEmitter.emit(
        ACTIVITY_EVENT,
        new ActivityEvent(
          createNetDto.schedulerId
            ? ActivityType.NET_CREATED_FROM_SCHEDULER
            : ActivityType.NET_CREATED,
          EntityType.NET,
          saved.id,
          null,
          actorCallSign,
          null,
          createNetDto.schedulerId
            ? { netName: saved.name, schedulerId: createNetDto.schedulerId }
            : { netName: saved.name },
        ),
      );

      return this.findOne(saved.id);
    } catch (error) {
      if (error.code === '23505') {
        throw new ConflictException('error.alreadyExists');
      }
      console.error('Net save error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  /**
   * Internal: create a net from a scheduler (cron or scheduler create/update).
   * Skips user/branch membership check. Caller must pass valid scheduler-backed DTO.
   */
  async createFromScheduler(
    createNetDto: CreateNetDto,
    createdBy: string,
    actorCallSign: string,
  ) {
    const operator = await this.operatorService.findOne(
      createNetDto.operatorId,
    );
    if (!operator) {
      throw new NotFoundException('Operator not found');
    }
    const branch = await this.branchService.findOne(createNetDto.branchId);
    if (!branch.isActive) {
      throw new BadRequestException('error.branchInactive');
    }
    if (
      !createNetDto.communicationChannels ||
      createNetDto.communicationChannels.length === 0
    ) {
      throw new BadRequestException(
        'error.atLeastOneCommunicationChannelRequired',
      );
    }
    const hasChannel = createNetDto.communicationChannels.some(
      (c) => c.communicationChannelId,
    );
    const hasSimplex = createNetDto.communicationChannels.some(
      (c) => c.isSimplexAdHoc && c.simplexFrequency,
    );
    if (!hasChannel && !hasSimplex) {
      throw new BadRequestException(
        'error.atLeastOneCommunicationChannelRequired',
      );
    }

    const net = new Net();
    net.name = createNetDto.name;
    net.operator = operator;
    net.operatorCallSign = operator.callSign;
    net.branchId = createNetDto.branchId;
    net.branchCallSignId = createNetDto.branchCallSignId || null;
    net.callSign = createNetDto.callSign ?? null;
    net.isActive = true;
    if (!net.callSign && createNetDto.schedulerId) {
      this.logger.warn(
        `Creating a net from scheduler without a station call sign: ${createNetDto.schedulerId}`,
      );
    }
    net.createdBy = createdBy;
    net.updatedBy = [];
    if (createNetDto.scheduledAt != null) {
      net.scheduledAt = new Date(createNetDto.scheduledAt);
    }
    if (createNetDto.estimatedDurationMinutes != null) {
      net.estimatedDurationMinutes = createNetDto.estimatedDurationMinutes;
    }
    if (createNetDto.schedulerId != null) {
      net.schedulerId = createNetDto.schedulerId;
    }
    if (createNetDto.certificateTemplateId !== undefined) {
      if (createNetDto.certificateTemplateId) {
        await this.certificateTemplateService.findOne(
          createNetDto.certificateTemplateId,
          createNetDto.branchId,
        );
        net.certificateTemplateId = createNetDto.certificateTemplateId;
      } else {
        net.certificateTemplateId = null;
      }
    }

    try {
      const saved = await this.netRepository.save(net);
      const channelRecords = createNetDto.communicationChannels.map((ch) => {
        const nc = new NetCommunicationChannel();
        nc.net = saved;
        nc.communicationChannelId = ch.communicationChannelId ?? null;
        nc.isSimplexAdHoc = ch.isSimplexAdHoc ?? false;
        nc.simplexFrequency = ch.simplexFrequency ?? null;
        nc.createdBy = createdBy;
        nc.updatedBy = [];
        return nc;
      });
      await this.netCommunicationChannelRepository.save(channelRecords);

      this.eventEmitter.emit(
        ACTIVITY_EVENT,
        new ActivityEvent(
          ActivityType.NET_CREATED_FROM_SCHEDULER,
          EntityType.NET,
          saved.id,
          null,
          actorCallSign,
          null,
          {
            netName: saved.name,
            schedulerId: createNetDto.schedulerId ?? undefined,
          },
        ),
      );

      return this.findOne(saved.id);
    } catch (error) {
      if (error.code === '23505') {
        throw new ConflictException('error.alreadyExists');
      }
      throw new InternalServerErrorException('error.internal');
    }
  }

  async update(
    id: string,
    updateNetDto: UpdateNetDto,
    updatedBy: string,
    _userId: string,
  ) {
    // Validate operator
    const operator = await this.operatorService.findOne(
      updateNetDto.operatorId,
    );

    if (!operator) {
      throw new NotFoundException('Operator not found');
    }

    // First, fetch net with communication channels to validate
    const netWithChannels = await this.findOne(id);

    // BranchId is IMMUTABLE - cannot be changed
    // This is enforced at the DTO level (not in UpdateNetDto), but we check here too for safety

    // Resolve station call sign and enforce the started-net lock.
    const branch = await this.branchService.findOne(netWithChannels.branchId);
    const resolvedCallSign = resolveStationCallSign({
      branchCallSignId: updateNetDto.branchCallSignId,
      callSign: updateNetDto.callSign,
      branch,
      mode: 'update',
    });
    if (
      !resolvedCallSign.unchanged &&
      netWithChannels.callSign != null &&
      netWithChannels.startedAt != null &&
      (resolvedCallSign.callSign ?? '').toUpperCase() !==
        (netWithChannels.callSign ?? '').toUpperCase()
    ) {
      throw new BadRequestException('error.netCallSignLocked');
    }

    // Validate communication channels if provided
    if (updateNetDto.communicationChannels !== undefined) {
      if (updateNetDto.communicationChannels.length === 0) {
        throw new BadRequestException(
          'error.atLeastOneCommunicationChannelRequired',
        );
      }

      const hasCommunicationChannel = updateNetDto.communicationChannels.some(
        (channel) => channel.communicationChannelId,
      );
      const hasSimplex = updateNetDto.communicationChannels.some(
        (channel) => channel.isSimplexAdHoc && channel.simplexFrequency,
      );

      if (!hasCommunicationChannel && !hasSimplex) {
        throw new BadRequestException(
          'error.atLeastOneCommunicationChannelRequired',
        );
      }

      // Delete existing communication channel records
      await this.netCommunicationChannelRepository.delete({ netId: id });

      // Create new communication channel records
      const channelRecords = updateNetDto.communicationChannels.map(
        (channelDto) => {
          const netChannel = new NetCommunicationChannel();
          netChannel.netId = id;
          netChannel.communicationChannelId =
            channelDto.communicationChannelId || null;
          netChannel.isSimplexAdHoc = channelDto.isSimplexAdHoc || false;
          netChannel.simplexFrequency = channelDto.simplexFrequency || null;
          netChannel.createdBy = updatedBy;
          netChannel.updatedBy = [];
          return netChannel;
        },
      );

      await this.netCommunicationChannelRepository.save(channelRecords);
    }

    // Now fetch a fresh net entity WITHOUT communication channel relation to avoid TypeORM tracking issues
    const net = await this.netRepository.findOne({
      where: { id },
      relations: { operator: true, branch: true, branchCallSign: true },
    });

    if (!net) {
      throw new NotFoundException('Net not found');
    }

    // Update net fields
    net.name = updateNetDto.name;
    const operatorChanged = net.operator?.id !== operator.id;
    net.operator = operator;
    if (operatorChanged || !net.operatorCallSign) {
      net.operatorCallSign = operator.callSign;
    }
    if (updateNetDto.startedAt !== undefined) {
      net.startedAt = updateNetDto.startedAt;
    }
    if (updateNetDto.endedAt !== undefined) {
      net.endedAt = updateNetDto.endedAt;
    }
    if (!resolvedCallSign.unchanged) {
      net.branchCallSignId = resolvedCallSign.branchCallSignId;
      net.callSign = resolvedCallSign.callSign;
    }
    if (updateNetDto.scheduledAt !== undefined) {
      net.scheduledAt = updateNetDto.scheduledAt
        ? new Date(updateNetDto.scheduledAt)
        : null;
    }
    if (updateNetDto.estimatedDurationMinutes !== undefined) {
      net.estimatedDurationMinutes = updateNetDto.estimatedDurationMinutes;
    }
    if (updateNetDto.certificateTemplateId !== undefined) {
      if (updateNetDto.certificateTemplateId) {
        await this.certificateTemplateService.findOne(
          updateNetDto.certificateTemplateId,
          net.branchId,
        );
        net.certificateTemplateId = updateNetDto.certificateTemplateId;
      } else {
        net.certificateTemplateId = null;
      }
    }
    net.updatedBy = [...(net.updatedBy || []), updatedBy];

    const saved = await this.netRepository.save(net);
    return this.findOne(saved.id);
  }

  async delete(id: string) {
    const attendees = await this.attendeeRepository.find({
      where: { net: { id } },
      select: { id: true },
    });
    const attendeeIds = attendees.map((a) => a.id);
    const released =
      await this.logbookMatchingService.releaseAttendees(attendeeIds);
    await this.netRepository.delete(id);
    await this.logbookMatchingService.rematchEntries(released);
  }

  async startNet(
    id: string,
    updatedBy: string,
    actorCallSign: string,
    addOperatorAsAttendee: boolean = false,
  ) {
    const net = await this.findOne(id);
    if (!net.callSign) {
      throw new BadRequestException('error.netCallSignRequired');
    }
    net.startedAt = new Date();
    net.updatedBy = [...(net.updatedBy || []), updatedBy];
    const savedNet = await this.netRepository.save(net);

    this.eventEmitter.emit(
      ACTIVITY_EVENT,
      new ActivityEvent(
        ActivityType.NET_STARTED,
        EntityType.NET,
        savedNet.id,
        null,
        actorCallSign,
        null,
        { netName: net.name },
      ),
    );

    if (addOperatorAsAttendee && net.operator) {
      const existingAttendee = await this.attendeeRepository.findOne({
        where: { operator: { id: net.operator.id }, net: { id } },
      });

      if (!existingAttendee) {
        const attendee = new Attendee();
        attendee.callSign = net.operator.callSign;
        attendee.name = net.operator.fullName;
        attendee.country = net.operator.country;
        attendee.city = net.operator.city;
        attendee.district = net.operator.district;
        attendee.readability = 5;
        attendee.signalStrength = 9;
        attendee.operator = net.operator;
        attendee.net = savedNet;
        attendee.createdBy = updatedBy;
        attendee.updatedBy = [];
        await this.attendeeRepository.save(attendee);
      }
    }

    return this.findOne(id);
  }

  async endNet(id: string, updatedBy: string, actorCallSign: string) {
    const net = await this.findOne(id);
    if (net.endedAt) {
      return net;
    }
    const now = new Date();
    if (net.startedAt) {
      const segmentMinutes = Math.round(
        (now.getTime() - new Date(net.startedAt).getTime()) / 60000,
      );
      net.totalDurationMinutes =
        (net.totalDurationMinutes ?? 0) + segmentMinutes;
    }
    net.endedAt = now;
    net.updatedBy = [...(net.updatedBy || []), updatedBy];
    const saved = await this.netRepository.save(net);

    this.eventEmitter.emit(
      ACTIVITY_EVENT,
      new ActivityEvent(
        ActivityType.NET_ENDED,
        EntityType.NET,
        saved.id,
        null,
        actorCallSign,
        null,
        { netName: net.name, attendeeCount: net.attendeeCount },
      ),
    );

    // If this net was created from a one-time scheduler, delete the scheduler now that the net is completed.
    if (saved.schedulerId) {
      try {
        const scheduler = await this.netSchedulerRepository.findOne({
          where: { id: saved.schedulerId },
        });
        if (scheduler && scheduler.recurrence === NetRecurrence.ONE_TIME) {
          await this.netSchedulerRepository.delete(scheduler.id);
        }
      } catch (err) {
        console.error('Error deleting one-time scheduler after net end:', err);
      }
    }

    return saved;
  }

  async findOne(id: string) {
    const net = await this.netRepository
      .createQueryBuilder('net')
      .leftJoinAndSelect('net.operator', 'operator')
      .leftJoinAndSelect('operator.user', 'user')
      .leftJoinAndSelect('net.branch', 'branch')
      .leftJoinAndSelect('net.branchCallSign', 'branchCallSign')
      .leftJoinAndSelect('net.certificateTemplate', 'certificateTemplate')
      .leftJoinAndSelect('net.communicationChannels', 'communicationChannels')
      .leftJoinAndSelect(
        'communicationChannels.communicationChannel',
        'channelDetails',
      )
      .where('net.id = :id', { id })
      .getOne();

    if (!net) {
      throw new NotFoundException('Net not found');
    }

    // Get attendee count separately
    const attendeeCount = await this.attendeeRepository
      .createQueryBuilder('attendee')
      .where('attendee.netId = :netId', { netId: id })
      .getCount();

    return {
      ...net,
      attendeeCount,
    };
  }

  async findAll(
    query: {
      search?: string;
      status?: 'all' | 'active' | 'pending' | 'completed' | 'cancelled';
      dateFilter?: 'all' | 'week' | 'month' | '3months';
      branchId?: string;
      branchFilter?: 'selected' | 'my-branches' | 'all';
      limit?: number;
      offset?: number;
    } = {},
    userId?: string,
  ) {
    const {
      search,
      status = 'all',
      dateFilter = 'all',
      branchId,
      branchFilter,
    } = query;
    const usePagination =
      query.limit !== undefined || query.offset !== undefined;
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;

    const qb = this.netRepository
      .createQueryBuilder('net')
      .leftJoinAndSelect('net.operator', 'operator')
      .leftJoinAndSelect('operator.user', 'user')
      .leftJoinAndSelect('net.branch', 'branch')
      .leftJoinAndSelect('net.branchCallSign', 'branchCallSign')
      .leftJoin('net.attendees', 'attendee')
      .addSelect('COUNT(DISTINCT attendee.id)', 'attendeeCount')
      .groupBy('net.id')
      .addGroupBy('operator.id')
      .addGroupBy('user.id')
      .addGroupBy('branch.id')
      .addGroupBy('branchCallSign.id');

    if (search) {
      const searchTerm = normalizeTurkishSearchTerm(search);
      qb.andWhere(
        '(LOWER(net.name) LIKE :search OR LOWER(operator.callSign) LIKE :search)',
        { search: searchTerm },
      );
    }

    if (branchFilter === 'all') {
      // No branch filter: system-wide nets
    } else if (branchId) {
      qb.andWhere('net.branchId = :branchId', { branchId });
    } else if (userId) {
      const effectiveRole = await this.userService.getEffectiveRole(userId);
      if (effectiveRole === GlobalRole.SUPER_ADMIN) {
        // Üyelik satırı olmasa da sistem yöneticisi tüm çevrimleri görebilir
      } else {
        const userBranches =
          await this.membershipService.getUserBranches(userId);
        const userBranchIds = userBranches.map((m) => m.branchId);
        if (userBranchIds.length > 0) {
          qb.andWhere('net.branchId IN (:...userBranchIds)', { userBranchIds });
        } else {
          qb.andWhere('1 = 0');
        }
      }
    }

    if (status !== 'all') {
      if (status === 'active') {
        qb.andWhere('net.startedAt IS NOT NULL AND net.endedAt IS NULL');
      } else if (status === 'pending') {
        qb.andWhere('net.startedAt IS NULL AND net.endedAt IS NULL');
      } else if (status === 'completed') {
        qb.andWhere('net.startedAt IS NOT NULL AND net.endedAt IS NOT NULL');
      } else if (status === 'cancelled') {
        qb.andWhere('net.startedAt IS NULL AND net.endedAt IS NOT NULL');
      }
    }

    if (dateFilter !== 'all') {
      const now = new Date();
      let cutoff: Date;
      if (dateFilter === 'week') {
        cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
      } else if (dateFilter === 'month') {
        cutoff = new Date(now.getFullYear(), now.getMonth(), 1);
      } else {
        cutoff = new Date(now.getFullYear(), now.getMonth() - 2, 1);
      }
      qb.andWhere('COALESCE(net.startedAt, net.createdAt) >= :cutoff', {
        cutoff,
      });
    }

    qb.orderBy(
      `CASE 
        WHEN net.startedAt IS NOT NULL AND net.endedAt IS NULL THEN 0 
        WHEN net.startedAt IS NULL AND net.endedAt IS NULL THEN 1 
        WHEN net.startedAt IS NOT NULL AND net.endedAt IS NOT NULL THEN 2 
        ELSE 3 
      END`,
      'ASC',
    );
    qb.addOrderBy('COALESCE(net.scheduledAt, net.createdAt)', 'DESC');

    const countQb = qb.clone();
    const total = await countQb.getCount();

    if (usePagination) {
      qb.limit(Math.min(limit, 100));
      qb.offset(offset);
    }

    const nets = await qb.getRawAndEntities();

    const netsData = nets.entities.map((net, index) => ({
      ...net,
      attendeeCount: Number(nets.raw[index]?.attendeeCount || 0),
    }));

    if (usePagination) {
      return {
        data: netsData,
        total,
        limit,
        offset,
      };
    }

    return netsData;
  }

  async nameExists(name: string): Promise<boolean> {
    const count = await this.netRepository.count({ where: { name } });
    return count > 0;
  }

  /** Cancel pending nets for a given date (GMT+3). dateStr: YYYY-MM-DD. Used by cron. */
  async cancelPendingNetsForDate(dateStr: string): Promise<number> {
    const startOfDay = new Date(`${dateStr}T00:00:00+03:00`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999+03:00`);
    const result = await this.netRepository
      .createQueryBuilder()
      .update(Net)
      .set({ endedAt: endOfDay })
      .where('startedAt IS NULL')
      .andWhere('endedAt IS NULL')
      .andWhere('scheduledAt >= :startOfDay', { startOfDay })
      .andWhere('scheduledAt <= :endOfDay', { endOfDay })
      .execute();
    return result.affected ?? 0;
  }

  /** Returns true if a net exists for this scheduler on the given date (GMT+3). dateStr: YYYY-MM-DD. */
  async existsBySchedulerIdAndDate(
    schedulerId: string,
    dateStr: string,
  ): Promise<boolean> {
    const startOfDay = new Date(`${dateStr}T00:00:00+03:00`);
    const endOfDay = new Date(`${dateStr}T23:59:59.999+03:00`);
    const count = await this.netRepository
      .createQueryBuilder('net')
      .where('net.schedulerId = :schedulerId', { schedulerId })
      .andWhere('net.scheduledAt >= :startOfDay', { startOfDay })
      .andWhere('net.scheduledAt <= :endOfDay', { endOfDay })
      .getCount();
    return count > 0;
  }

  async changeOperator(
    id: string,
    operatorId: string,
    updatedBy: string,
    isSuperAdmin: boolean = false,
  ) {
    const net = await this.findOne(id);

    if (net.startedAt && !isSuperAdmin) {
      throw new ForbiddenException('error.operatorChangeNotAllowed');
    }

    const operator = await this.operatorService.findOne(operatorId);
    const operatorChanged = net.operator?.id !== operator.id;
    net.operator = operator;
    if (operatorChanged || !net.operatorCallSign) {
      net.operatorCallSign = operator.callSign;
    }
    net.updatedBy = [...(net.updatedBy || []), updatedBy];
    return this.netRepository.save(net);
  }
}
