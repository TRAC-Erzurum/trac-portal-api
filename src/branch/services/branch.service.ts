import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Contest } from '../../contest/entities/contest.entity';
import { In, Repository } from 'typeorm';
import { Branch } from '../entities/branch.entity';
import { BranchCallSign } from '../entities/branch-call-sign.entity';
import { OperatorBranchMembership } from '../entities/operator-branch-membership.entity';
import { User } from '../../user/entities/user.entity';
import { Operator } from '../../operator/entities/operator.entity';
import { CreateBranchDto } from '../dto/create-branch.dto';
import { UpdateBranchDto } from '../dto/update-branch.dto';
import { DeleteBranchDto } from '../dto/delete-branch.dto';
import { BranchRole, GlobalRole } from '../../auth/enums/role.enum';
import { MembershipStatus } from '../enums/membership-status.enum';
import { Net } from '../../net/entities/net.entity';
import {
  applyNetFilters,
  applyNetSearch,
  buildNetFacets,
  findNetFacetRows,
  findNetPage,
  NetDateFilter,
  NetSort,
  NetStatus,
} from '../../net/utils/net-list.util';
import { FacetsDto } from '../../shared/dto/facet.dto';
import {
  normalizeTurkishSearchTerm,
  turkishSearchCondition,
} from '../../shared/utils/turkish-search.util';
import {
  isValidCallSignFormat,
  normalizePlainCallSign,
} from '../../shared/utils/call-sign.util';
import {
  normalizeLocation,
  withCanonicalLocation,
} from '../../qth/utils/location.util';
import { LogbookMatchingService } from '../../logbook/services/logbook-matching.service';

@Injectable()
export class BranchService {
  constructor(
    @InjectRepository(Branch)
    private readonly branchRepository: Repository<Branch>,
    @InjectRepository(BranchCallSign)
    private readonly callSignRepository: Repository<BranchCallSign>,
    @InjectRepository(OperatorBranchMembership)
    private readonly membershipRepository: Repository<OperatorBranchMembership>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    private readonly logbookMatchingService: LogbookMatchingService,
    @InjectRepository(Contest)
    private readonly contestRepository: Repository<Contest>,
  ) {}

  async create(
    dto: CreateBranchDto,
    createdBy: string,
    _actorCallSign: string,
  ): Promise<Branch> {
    // Check if branch name already exists
    const existingBranch = await this.branchRepository.findOne({
      where: { name: dto.name },
    });
    if (existingBranch) {
      throw new ConflictException('error.branchNameExists');
    }

    const inputCallSigns = dto.callSigns ?? [];
    let normalizedCallSigns: string[] = [];

    if (inputCallSigns.length > 0) {
      for (const item of inputCallSigns) {
        const trimmed = (item.callSign ?? '').trim();
        if (!isValidCallSignFormat(trimmed, { allowSlashes: false })) {
          throw new BadRequestException('error.callSignPlainOnly');
        }
      }

      normalizedCallSigns = inputCallSigns.map((item) =>
        normalizePlainCallSign((item.callSign ?? '').trim()),
      );
      if (new Set(normalizedCallSigns).size !== normalizedCallSigns.length) {
        throw new ConflictException('error.duplicateCallSigns');
      }

      // Check if any callSign already exists in another branch
      const existingCallSigns = await this.callSignRepository
        .createQueryBuilder('cs')
        .where('cs.callSign IN (:...callSigns)', {
          callSigns: normalizedCallSigns,
        })
        .getMany();
      if (existingCallSigns.length > 0) {
        throw new ConflictException('error.callSignExists');
      }

      // Check that none of the call signs are used by an operator
      const usedByOperator = await this.operatorRepository
        .createQueryBuilder('op')
        .where('op.callSign IN (:...callSigns)', {
          callSigns: normalizedCallSigns,
        })
        .getCount();
      if (usedByOperator > 0) {
        throw new ConflictException('error.callSignUsedByOperator');
      }
    }

    // Create branch
    const branch = new Branch();
    branch.name = dto.name;
    branch.type = dto.type;
    const location = normalizeLocation({
      country: dto.country,
      city: dto.city,
    });
    branch.country = location.country;
    branch.city = location.city;
    branch.address = dto.address;
    branch.phone = dto.phone;
    branch.email = dto.email;
    branch.isHeadquarters = false;
    branch.isActive = true;
    branch.createdBy = createdBy;
    branch.updatedBy = [];

    if (inputCallSigns.length > 0) {
      const hasDefault = inputCallSigns.some((cs) => cs.isDefault);
      const callSigns = normalizedCallSigns.map((callSignValue, index) => {
        const callSign = new BranchCallSign();
        callSign.callSign = callSignValue;
        callSign.isDefault = hasDefault
          ? inputCallSigns[index].isDefault
          : index === 0;
        callSign.branch = branch;
        callSign.createdBy = createdBy;
        callSign.updatedBy = [];
        return callSign;
      });

      branch.callSigns = callSigns;
    } else {
      branch.callSigns = [];
    }

    try {
      const saved = await this.branchRepository.save(branch);

      const superAdminIds = new Set(
        (
          await this.userRepository.find({
            where: { globalRole: GlobalRole.SUPER_ADMIN },
            select: { id: true },
          })
        ).map((a) => a.id),
      );

      if (!superAdminIds.has(createdBy)) {
        const creatorOperator = await this.operatorRepository.findOne({
          where: { user: { id: createdBy } },
        });
        if (!creatorOperator) {
          throw new BadRequestException('error.userMustHaveOperator');
        }
        const existingCreatorMembership =
          await this.membershipRepository.findOne({
            where: {
              operatorId: creatorOperator.id,
              branchId: saved.id,
            },
          });
        if (!existingCreatorMembership) {
          const creatorMembership = new OperatorBranchMembership();
          creatorMembership.operatorId = creatorOperator.id;
          creatorMembership.branchId = saved.id;
          creatorMembership.role = BranchRole.ADMIN;
          creatorMembership.status = MembershipStatus.APPROVED;
          creatorMembership.createdBy = createdBy;
          creatorMembership.updatedBy = [];
          await this.membershipRepository.save(creatorMembership);
        }
      }

      return this.findOne(saved.id);
    } catch (error) {
      const dbError = error as { code?: string; constraint?: string };
      if (dbError.code === '23505') {
        if (dbError.constraint?.includes('name')) {
          throw new ConflictException('error.branchNameExists');
        }
        if (dbError.constraint?.includes('callSign')) {
          throw new ConflictException('error.callSignExists');
        }
        throw new ConflictException('error.alreadyExists');
      }
      console.error('Branch save error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async findAll(
    options: {
      includeInactive?: boolean;
      search?: string;
      pageNumber?: number;
      pageSize?: number;
      withFacets?: boolean;
      /**
       * Viewer's approved branches. When set, the headquarters comes first,
       * then these branches, then the rest; by name within each part.
       */
      ownBranchIds?: string[];
    } = {},
  ): Promise<{ data: Branch[]; total: number; facets?: FacetsDto }> {
    const qb = this.branchRepository
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.callSigns', 'callSigns');

    if (options.ownBranchIds) {
      qb.orderBy('branch.isHeadquarters', 'DESC');
      if (options.ownBranchIds.length) {
        // Ordered by select alias: TypeORM's paginated DISTINCT query cannot
        // take a raw expression as an order key.
        qb.addSelect(
          'CASE WHEN branch.id IN (:...ownBranchIds) THEN 1 ELSE 0 END',
          'own_branch_rank',
        )
          .addOrderBy('own_branch_rank', 'DESC')
          .setParameter('ownBranchIds', options.ownBranchIds);
      }
    }
    qb.addOrderBy('branch.name', 'ASC').addOrderBy('branch.id', 'ASC');

    if (options.search) {
      const searchTerm = normalizeTurkishSearchTerm(options.search);
      qb.andWhere(
        `(${turkishSearchCondition('branch.name')} OR EXISTS (SELECT 1 FROM branch_call_signs bcs WHERE bcs."branchId" = branch.id AND ${turkishSearchCondition('bcs."callSign"')}))`,
        { search: searchTerm },
      );
    }

    const facetBase =
      options.withFacets && (options.pageNumber ?? 1) === 1
        ? qb.clone()
        : undefined;

    if (!options.includeInactive) {
      qb.andWhere('branch.isActive = :isActive', { isActive: true });
    }

    const total = await qb.getCount();

    if (options.pageNumber && options.pageSize) {
      qb.skip((options.pageNumber - 1) * options.pageSize).take(
        options.pageSize,
      );
    }

    const data = await qb.getMany();

    if (!facetBase) return { data, total };

    const all = await facetBase.getCount();
    const active = await facetBase
      .andWhere('branch.isActive = :isActive', { isActive: true })
      .getCount();
    const facets: FacetsDto = {
      includeInactive: [
        { value: 'false', count: active },
        { value: 'true', count: all },
      ],
    };

    return { data, total, facets };
  }

  async findOne(id: string): Promise<Branch> {
    const branch = await this.branchRepository
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.callSigns', 'callSigns')
      .where('branch.id = :id', { id })
      .getOne();

    if (!branch) {
      throw new NotFoundException('error.branchNotFound');
    }

    return branch;
  }

  async findHeadquarters(): Promise<Branch | null> {
    return this.branchRepository.findOne({
      where: { isHeadquarters: true, isActive: true },
    });
  }

  async update(
    id: string,
    dto: UpdateBranchDto,
    updatedBy: string,
  ): Promise<Branch> {
    const branch = await this.branchRepository.findOne({ where: { id } });
    if (!branch) {
      throw new NotFoundException('error.branchNotFound');
    }

    // For headquarters: only allow contact info updates
    if (branch.isHeadquarters) {
      // Name cannot be changed for headquarters
      if (dto.name && dto.name !== branch.name) {
        throw new ForbiddenException('error.cannotEditHeadquarters');
      }

      // Only update contact info for headquarters
      if (dto.address !== undefined) {
        branch.address = dto.address;
      }
      if (dto.phone !== undefined) {
        branch.phone = dto.phone;
      }
      if (dto.email !== undefined) {
        branch.email = dto.email;
      }

      // Update audit fields
      branch.updatedBy = [...(branch.updatedBy || []), updatedBy];

      try {
        const saved = await this.branchRepository.save(branch);
        return this.findOne(saved.id);
      } catch (error) {
        console.error('Branch update error:', error);
        throw new InternalServerErrorException('error.internal');
      }
    }

    // For regular branches: proceed with full update logic
    // Check name uniqueness if name is being updated
    if (dto.name && dto.name !== branch.name) {
      const existingBranch = await this.branchRepository.findOne({
        where: { name: dto.name },
      });
      if (existingBranch) {
        throw new ConflictException('error.branchNameExists');
      }
      branch.name = dto.name;
    }

    // Update other fields
    if (dto.type !== undefined) {
      branch.type = dto.type;
    }
    if (dto.address !== undefined) {
      branch.address = dto.address;
    }
    if (dto.phone !== undefined) {
      branch.phone = dto.phone;
    }
    if (dto.email !== undefined) {
      branch.email = dto.email;
    }
    const location = withCanonicalLocation({
      country: dto.country,
      city: dto.city,
    });
    if (location.country !== undefined) {
      branch.country = location.country;
    }
    if (location.city !== undefined) {
      branch.city = location.city;
    }

    // Handle callSign updates if provided
    if (dto.callSigns !== undefined) {
      const callSignValues = dto.callSigns.map((cs) =>
        normalizePlainCallSign((cs.callSign ?? '').trim()),
      );

      if (dto.callSigns.length > 0) {
        for (const item of dto.callSigns) {
          const trimmed = (item.callSign ?? '').trim();
          if (!isValidCallSignFormat(trimmed, { allowSlashes: false })) {
            throw new BadRequestException('error.callSignPlainOnly');
          }
        }

        if (new Set(callSignValues).size !== callSignValues.length) {
          throw new ConflictException('error.duplicateCallSigns');
        }

        // Check conflicts with other branches
        const conflicts = await this.callSignRepository
          .createQueryBuilder('cs')
          .where('cs."callSign" IN (:...values)', { values: callSignValues })
          .andWhere('cs."branchId" != :branchId', { branchId: id })
          .getCount();

        if (conflicts > 0) {
          throw new ConflictException('error.callSignExists');
        }

        // Check that none of the call signs are used by an operator
        const usedByOperator = await this.operatorRepository
          .createQueryBuilder('op')
          .where('op.callSign IN (:...values)', { values: callSignValues })
          .getCount();
        if (usedByOperator > 0) {
          throw new ConflictException('error.callSignUsedByOperator');
        }
      }

      // Delete all existing and recreate
      await this.callSignRepository.delete({ branchId: id });

      const hasDefault = dto.callSigns.some((cs) => cs.isDefault);
      for (let i = 0; i < dto.callSigns.length; i++) {
        const cs = new BranchCallSign();
        cs.branchId = id;
        cs.callSign = callSignValues[i];
        cs.isDefault = hasDefault ? dto.callSigns[i].isDefault : i === 0;
        cs.createdBy = updatedBy;
        await this.callSignRepository.save(cs);
      }
    }

    branch.updatedBy = [...(branch.updatedBy || []), updatedBy];

    try {
      const saved = await this.branchRepository.save(branch);
      return this.findOne(saved.id);
    } catch (error) {
      const dbError = error as { code?: string; constraint?: string };
      if (dbError.code === '23505') {
        if (dbError.constraint?.includes('name')) {
          throw new ConflictException('error.branchNameExists');
        }
      }
      console.error('Branch update error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async deactivate(
    id: string,
    updatedBy: string,
    _actorCallSign: string,
  ): Promise<Branch> {
    const branch = await this.findOne(id);

    // Prevent deactivating headquarters
    if (branch.isHeadquarters) {
      throw new ForbiddenException('error.cannotDeactivateHeadquarters');
    }

    branch.isActive = false;
    branch.updatedBy = [...(branch.updatedBy || []), updatedBy];

    try {
      const saved = await this.branchRepository.save(branch);
      return saved;
    } catch (error) {
      console.error('Branch deactivate error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async activate(
    id: string,
    updatedBy: string,
    _actorCallSign: string,
  ): Promise<Branch> {
    const branch = await this.findOne(id);

    branch.isActive = true;
    branch.updatedBy = [...(branch.updatedBy || []), updatedBy];

    try {
      const saved = await this.branchRepository.save(branch);
      return saved;
    } catch (error) {
      console.error('Branch activate error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async findInactive(): Promise<Branch[]> {
    return this.branchRepository
      .createQueryBuilder('branch')
      .leftJoinAndSelect('branch.callSigns', 'callSigns')
      .where('branch.isActive = :isActive', { isActive: false })
      .orderBy('branch.name', 'ASC')
      .getMany();
  }

  async delete(id: string, dto: DeleteBranchDto): Promise<void> {
    const branch = await this.findOne(id);

    if (branch.isHeadquarters) {
      throw new ForbiddenException('error.cannotDeleteHeadquarters');
    }

    if (branch.name.trim() !== dto.branchName.trim()) {
      throw new BadRequestException('error.branchNameMismatch');
    }

    const contestCount = await this.contestRepository.count({
      where: { branchId: id },
    });
    if (contestCount > 0) {
      throw new BadRequestException('error.branchHasContests');
    }

    const manager = this.branchRepository.manager;
    const releasedEntryIds: string[] = [];
    await manager.transaction(async (tx) => {
      const { Net } = await import('../../net/entities/net.entity');
      const { Attendee } = await import('../../net/entities/attendee.entity');
      const { NetCommunicationChannel } =
        await import('../../net/entities/net-communication-channel.entity');

      const netRepo = tx.getRepository(Net);
      const attendeeRepo = tx.getRepository(Attendee);
      const netChannelRepo = tx.getRepository(NetCommunicationChannel);

      const nets = await netRepo.find({
        where: { branchId: id },
        select: { id: true },
      });
      const netIds = nets.map((n) => n.id);

      if (netIds.length > 0) {
        const attendees = await attendeeRepo.find({
          where: { net: { id: In(netIds) } },
          select: { id: true },
        });
        const attendeeIds = attendees.map((a) => a.id);
        releasedEntryIds.push(
          ...(await this.logbookMatchingService.releaseAttendees(
            attendeeIds,
            tx,
          )),
        );
      }

      for (const netId of netIds) {
        await attendeeRepo.delete({ net: { id: netId } });
        await netChannelRepo.delete({ netId });
      }
      if (netIds.length > 0) {
        await netRepo.delete({ branchId: id });
      }

      await tx.getRepository(OperatorBranchMembership).delete({ branchId: id });
      await tx.getRepository(BranchCallSign).delete({ branchId: id });
      await tx.getRepository(Branch).delete(id);
    });

    await this.logbookMatchingService.rematchEntries(releasedEntryIds);
  }

  async getBranchNets(
    branchId: string,
    opts: {
      search?: string;
      status?: NetStatus;
      dateFilter?: NetDateFilter;
      sort?: NetSort;
      limit?: number;
      offset?: number;
    } = {},
  ): Promise<
    | Net[]
    | {
        data: Net[];
        total: number;
        limit: number;
        offset: number;
        facets?: FacetsDto;
      }
  > {
    const { search, status, dateFilter, sort = 'newest' } = opts;
    const usePagination = opts.limit !== undefined || opts.offset !== undefined;
    const limit = Math.min(opts.limit ?? 50, 100);
    const offset = opts.offset ?? 0;
    const netRepository = this.branchRepository.manager.getRepository(Net);

    const qb = netRepository
      .createQueryBuilder('net')
      .leftJoin('net.operator', 'operator')
      .where('net.branchId = :branchId', { branchId });
    applyNetSearch(qb, search);
    applyNetFilters(qb, { status, dateFilter });

    const data = await findNetPage(
      netRepository,
      qb,
      sort,
      (pageQb) =>
        pageQb
          .leftJoinAndSelect('net.operator', 'operator')
          .leftJoinAndSelect('operator.user', 'user')
          .leftJoinAndSelect('net.branchCallSign', 'branchCallSign')
          .leftJoinAndSelect(
            'net.communicationChannels',
            'communicationChannels',
          )
          .leftJoinAndSelect(
            'communicationChannels.communicationChannel',
            'channelDetails',
          ),
      usePagination ? { limit, offset } : undefined,
    );

    if (!usePagination) return data;

    const total = await qb.getCount();
    if (offset !== 0) return { data, total, limit, offset };

    const rows = await findNetFacetRows(netRepository, { search, branchId });
    const facets = buildNetFacets(rows, { status, dateFilter });
    return { data, total, limit, offset, facets };
  }
}
