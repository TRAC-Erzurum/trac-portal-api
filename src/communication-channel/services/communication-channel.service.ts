import {
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { BranchCommunicationChannel } from '../entities/branch-communication-channel.entity';
import { RepeaterTalkgroup } from '../entities/repeater-talkgroup.entity';
import { CreateCommunicationChannelDto } from '../dto/create-communication-channel.dto';
import { UpdateCommunicationChannelDto } from '../dto/update-communication-channel.dto';
import { CommunicationChannelType } from '../enums/communication-channel-type.enum';
import { NetCommunicationChannel } from '../../net/entities/net-communication-channel.entity';
import { Net } from '../../net/entities/net.entity';
import {
  normalizeTurkishSearchTerm,
  turkishSearchCondition,
} from '../../shared/utils/turkish-search.util';
import { withCanonicalLocation } from '../../qth/utils/location.util';
import { FacetsDto } from '../../shared/dto/facet.dto';

/**
 * Clients that predate the channel's own country and city send `district`
 * alone; it is kept as sent.
 */
function canonicalChannelLocation<
  T extends { country?: string; city?: string; district?: string },
>(dto: T): T {
  if (dto.country === undefined && dto.city === undefined) return dto;
  return withCanonicalLocation(dto);
}

@Injectable()
export class CommunicationChannelService {
  constructor(
    @InjectRepository(BranchCommunicationChannel)
    private readonly communicationChannelRepository: Repository<BranchCommunicationChannel>,
    @InjectRepository(RepeaterTalkgroup)
    private readonly talkgroupRepository: Repository<RepeaterTalkgroup>,
  ) {}

  async create(
    dto: CreateCommunicationChannelDto,
    createdBy: string,
  ): Promise<BranchCommunicationChannel> {
    dto = canonicalChannelLocation(dto);
    const communicationChannel = new BranchCommunicationChannel();

    communicationChannel.branchId = dto.branchId;
    communicationChannel.type = dto.type;
    communicationChannel.repeaterMode = dto.repeaterMode;
    communicationChannel.brand = dto.brand;
    communicationChannel.description = dto.description;
    communicationChannel.isActive = dto.isActive ?? true;

    communicationChannel.location = dto.location;
    communicationChannel.country = dto.country;
    communicationChannel.city = dto.city;
    communicationChannel.district = dto.district;
    communicationChannel.latitude = dto.latitude;
    communicationChannel.longitude = dto.longitude;
    communicationChannel.altitude = dto.altitude;
    communicationChannel.coverage = dto.coverage;

    communicationChannel.rxFrequency = dto.rxFrequency;
    communicationChannel.txFrequency = dto.txFrequency;
    communicationChannel.offset = dto.offset;
    communicationChannel.txCtcssTone = dto.txCtcssTone;
    communicationChannel.rxCtcssTone = dto.rxCtcssTone;
    communicationChannel.txDcsCode = dto.txDcsCode;
    communicationChannel.txDcsPolarity = dto.txDcsPolarity;
    communicationChannel.rxDcsCode = dto.rxDcsCode;
    communicationChannel.rxDcsPolarity = dto.rxDcsPolarity;

    communicationChannel.echolinkNode = dto.echolinkNode;
    communicationChannel.echolinkName = dto.echolinkName;

    communicationChannel.aprsFrequency = dto.aprsFrequency;
    communicationChannel.aprsIsIgate = dto.aprsIsIgate;
    communicationChannel.aprsIsDigipeater = dto.aprsIsDigipeater;
    communicationChannel.aprsIgateMode = dto.aprsIgateMode;
    communicationChannel.aprsDigipeaterType = dto.aprsDigipeaterType;
    communicationChannel.aprsPath = dto.aprsPath;
    communicationChannel.aprsServer = dto.aprsServer;

    communicationChannel.hfFrequencyRange = dto.hfFrequencyRange;
    communicationChannel.hfMode = dto.hfMode;

    communicationChannel.dmrColorCode = dto.dmrColorCode;
    communicationChannel.dmrNetwork = dto.dmrNetwork;
    communicationChannel.dmrRepeaterId = dto.dmrRepeaterId;

    communicationChannel.createdBy = createdBy;
    communicationChannel.updatedBy = [];

    try {
      const saved =
        await this.communicationChannelRepository.save(communicationChannel);

      if (dto.talkgroups?.length) {
        const talkgroups = dto.talkgroups.map((tg) => {
          const entity = new RepeaterTalkgroup();
          entity.communicationChannelId = saved.id;
          entity.talkgroupId = tg.talkgroupId;
          entity.talkgroupName = tg.talkgroupName;
          entity.timeslot = tg.timeslot;
          entity.isStatic = tg.isStatic ?? true;
          entity.createdBy = createdBy;
          entity.updatedBy = [];
          return entity;
        });
        saved.talkgroups = await this.talkgroupRepository.save(talkgroups);
      }

      return saved;
    } catch (error) {
      console.error('Communication channel save error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async findAll(
    options: {
      branchId?: string;
      type?: CommunicationChannelType;
      search?: string;
      includeInactive?: boolean;
      hasLocation?: boolean;
      minimalBranch?: boolean;
      pageNumber?: number;
      pageSize?: number;
      sort?: 'type' | 'name' | 'city';
      city?: string;
      district?: string;
      active?: string;
      /** Listed first within their type in the default sort. */
      ownBranchIds?: string[];
      /** Sees their own passive stations. */
      viewerOperatorId?: string;
      excludePersonal?: boolean;
    } = {},
  ): Promise<{
    data: BranchCommunicationChannel[];
    total: number;
    facets?: FacetsDto;
  }> {
    const minimalBranch = options.minimalBranch === true;
    const qb = this.communicationChannelRepository
      .createQueryBuilder('channel')
      .orderBy('channel.type', 'ASC')
      .addOrderBy('channel.txFrequency', 'ASC');

    if (minimalBranch) {
      qb.leftJoin('channel.branch', 'branch').addSelect([
        'branch.id',
        'branch.name',
        'branch.city',
      ]);
    } else {
      qb.leftJoinAndSelect('channel.branch', 'branch');
    }
    qb.leftJoinAndSelect('channel.talkgroups', 'talkgroup');

    if (options.branchId) {
      qb.andWhere('channel.branchId = :branchId', {
        branchId: options.branchId,
      });
    }

    if (!options.includeInactive) {
      if (options.viewerOperatorId) {
        qb.andWhere(
          '(channel.isActive = :isActive OR channel.ownerOperatorId = :viewerOperatorId)',
          { isActive: true, viewerOperatorId: options.viewerOperatorId },
        );
      } else {
        qb.andWhere('channel.isActive = :isActive', { isActive: true });
      }
    }

    if (options.excludePersonal) {
      qb.andWhere('channel.ownerOperatorId IS NULL');
    }

    if (options.search) {
      const searchTerm = normalizeTurkishSearchTerm(options.search);
      qb.andWhere(
        turkishSearchCondition(
          'channel.description',
          'channel.location',
          'channel.stationCallSign',
        ),
        { search: searchTerm },
      );
    }

    if (options.hasLocation) {
      qb.andWhere(
        'channel.latitude IS NOT NULL AND channel.longitude IS NOT NULL',
      );
    }

    const facetBase = qb.clone();
    if (options.type)
      qb.andWhere('channel.type = :type', { type: options.type });
    if (options.active !== undefined) {
      qb.andWhere('channel.isActive = :active', {
        active: options.active === 'true',
      });
    }
    if (options.city)
      qb.andWhere('LOWER(channel.city) = LOWER(:city)', { city: options.city });
    if (options.district)
      qb.andWhere('LOWER(channel.district) = LOWER(:district)', {
        district: options.district,
      });

    const total = await qb.getCount();
    const pageNumber = options.pageNumber ?? 1;
    const facets =
      pageNumber === 1
        ? await this.createFacets(facetBase, options)
        : undefined;

    if (options.sort === 'name') {
      qb.orderBy('channel.description', 'ASC')
        .addOrderBy('channel.stationCallSign', 'ASC')
        .addOrderBy('channel.id', 'ASC');
    } else if (options.sort === 'city') {
      qb.orderBy('channel.city', 'ASC')
        .addOrderBy('channel.district', 'ASC')
        .addOrderBy('channel.id', 'ASC');
    } else {
      qb.orderBy('channel.type', 'ASC');
      if (options.ownBranchIds?.length) {
        // Ordered by select alias: TypeORM's paginated DISTINCT query cannot
        // take a raw expression as an order key.
        qb.addSelect(
          'CASE WHEN channel.branchId IN (:...ownBranchIds) THEN 1 ELSE 0 END',
          'own_branch_rank',
        )
          .addOrderBy('own_branch_rank', 'DESC')
          .setParameter('ownBranchIds', options.ownBranchIds);
      }
      qb.addOrderBy('channel.txFrequency', 'ASC').addOrderBy(
        'channel.id',
        'ASC',
      );
    }

    if (options.pageSize)
      qb.skip((pageNumber - 1) * options.pageSize).take(options.pageSize);

    let data: BranchCommunicationChannel[];
    if (minimalBranch) {
      const { entities, raw } = await qb.getRawAndEntities();
      data = entities.map((channel, i) => {
        const row = raw[i];
        if (row?.branch_id != null) {
          type ChannelWithMinimalBranch = Omit<
            BranchCommunicationChannel,
            'branch'
          > & {
            branch: { id: string; name: string; city?: string };
          };
          (channel as ChannelWithMinimalBranch).branch = {
            id: row.branch_id,
            name: row.branch_name,
            city: row.branch_city ?? undefined,
          };
        }
        return channel;
      });
    } else {
      data = await qb.getMany();
    }

    return { data, total, ...(facets ? { facets } : {}) };
  }

  async findByBranch(
    branchId: string,
    includeInactive: boolean = false,
    query: {
      pageNumber?: number;
      pageSize?: number;
      search?: string;
      type?: CommunicationChannelType;
      city?: string;
      district?: string;
      active?: string;
      sort?: 'type' | 'name' | 'city';
    },
  ): Promise<{
    data: BranchCommunicationChannel[];
    total: number;
    facets?: FacetsDto;
  }> {
    return this.findAll({
      ...query,
      branchId,
      includeInactive,
      ownBranchIds: undefined,
    });
  }

  private async createFacets(
    filtered: ReturnType<
      Repository<BranchCommunicationChannel>['createQueryBuilder']
    >,
    options: {
      includeInactive?: boolean;
      type?: CommunicationChannelType;
      city?: string;
      district?: string;
      active?: string;
      search?: string;
      hasLocation?: boolean;
    },
  ): Promise<FacetsDto> {
    const make = async (field: 'type' | 'city' | 'district' | 'active') => {
      const qb = filtered.clone();
      if (field !== 'type' && options.type)
        qb.andWhere('channel.type = :type', { type: options.type });
      if (field !== 'city' && options.city)
        qb.andWhere('LOWER(channel.city) = LOWER(:city)', {
          city: options.city,
        });
      if (field !== 'district' && options.district)
        qb.andWhere('LOWER(channel.district) = LOWER(:district)', {
          district: options.district,
        });
      if (field !== 'active' && options.active !== undefined) {
        qb.andWhere('channel.isActive = :active', {
          active: options.active === 'true',
        });
      }
      const value =
        field === 'active' ? 'channel.isActive' : `channel.${field}`;
      const rows = await qb
        .select(value, 'value')
        .addSelect('COUNT(DISTINCT channel.id)', 'count')
        .groupBy(value)
        .orderBy()
        .getRawMany<{ value: string | boolean; count: string }>();
      return rows.map((row) => ({
        value: String(row.value),
        count: Number(row.count),
      }));
    };
    const [type, city, district, active] = await Promise.all([
      make('type'),
      make('city'),
      make('district'),
      make('active'),
    ]);
    for (const option of Object.values(CommunicationChannelType)) {
      if (!type.some((item) => item.value === String(option)))
        type.push({ value: option, count: 0 });
    }
    if (!active.some((item) => item.value === 'true'))
      active.push({ value: 'true', count: 0 });
    if (
      options.includeInactive &&
      !active.some((item) => item.value === 'false')
    ) {
      active.push({ value: 'false', count: 0 });
    }
    return { type, city, district, active };
  }

  async findOne(
    id: string,
    minimalBranch?: boolean,
  ): Promise<BranchCommunicationChannel> {
    const qb = this.communicationChannelRepository
      .createQueryBuilder('channel')
      .leftJoinAndSelect('channel.talkgroups', 'talkgroup')
      .where('channel.id = :id', { id });

    if (minimalBranch) {
      qb.leftJoin('channel.branch', 'branch').addSelect([
        'branch.id',
        'branch.name',
        'branch.city',
      ]);
      const { entities, raw } = await qb.getRawAndEntities();
      const channel = entities[0];
      if (!channel) {
        throw new NotFoundException('error.communicationChannelNotFound');
      }
      const row = raw[0];
      if (row?.branch_id != null) {
        type ChannelWithMinimalBranch = Omit<
          BranchCommunicationChannel,
          'branch'
        > & {
          branch: { id: string; name: string; city?: string };
        };
        (channel as ChannelWithMinimalBranch).branch = {
          id: row.branch_id,
          name: row.branch_name,
          city: row.branch_city ?? undefined,
        };
      }
      return channel;
    }

    qb.leftJoinAndSelect('channel.branch', 'branch');
    const communicationChannel = await qb.getOne();
    if (!communicationChannel) {
      throw new NotFoundException('error.communicationChannelNotFound');
    }
    return communicationChannel;
  }

  async update(
    id: string,
    dto: UpdateCommunicationChannelDto,
    updatedBy: string,
  ): Promise<BranchCommunicationChannel> {
    const communicationChannel = await this.findOne(id);

    if (dto.type !== undefined) communicationChannel.type = dto.type;
    if (dto.repeaterMode !== undefined)
      communicationChannel.repeaterMode = dto.repeaterMode;
    if (dto.brand !== undefined) communicationChannel.brand = dto.brand;
    if (dto.description !== undefined)
      communicationChannel.description = dto.description;
    if (dto.isActive !== undefined)
      communicationChannel.isActive = dto.isActive;

    if (dto.location !== undefined)
      communicationChannel.location = dto.location;
    dto = canonicalChannelLocation(dto);
    if (dto.country !== undefined) communicationChannel.country = dto.country;
    if (dto.city !== undefined) communicationChannel.city = dto.city;
    if (dto.district !== undefined)
      communicationChannel.district = dto.district;
    if (dto.latitude !== undefined)
      communicationChannel.latitude = dto.latitude;
    if (dto.longitude !== undefined)
      communicationChannel.longitude = dto.longitude;
    if (dto.altitude !== undefined)
      communicationChannel.altitude = dto.altitude;
    if (dto.coverage !== undefined)
      communicationChannel.coverage = dto.coverage;

    if (dto.rxFrequency !== undefined)
      communicationChannel.rxFrequency = dto.rxFrequency;
    if (dto.txFrequency !== undefined)
      communicationChannel.txFrequency = dto.txFrequency;
    if (dto.offset !== undefined) communicationChannel.offset = dto.offset;
    if (dto.txCtcssTone !== undefined)
      communicationChannel.txCtcssTone = dto.txCtcssTone;
    if (dto.rxCtcssTone !== undefined)
      communicationChannel.rxCtcssTone = dto.rxCtcssTone;
    if (dto.txDcsCode !== undefined)
      communicationChannel.txDcsCode = dto.txDcsCode;
    if (dto.txDcsPolarity !== undefined)
      communicationChannel.txDcsPolarity = dto.txDcsPolarity;
    if (dto.rxDcsCode !== undefined)
      communicationChannel.rxDcsCode = dto.rxDcsCode;
    if (dto.rxDcsPolarity !== undefined)
      communicationChannel.rxDcsPolarity = dto.rxDcsPolarity;

    if (dto.echolinkNode !== undefined)
      communicationChannel.echolinkNode = dto.echolinkNode;
    if (dto.echolinkName !== undefined)
      communicationChannel.echolinkName = dto.echolinkName;

    if (dto.aprsFrequency !== undefined)
      communicationChannel.aprsFrequency = dto.aprsFrequency;
    if (dto.aprsIsIgate !== undefined)
      communicationChannel.aprsIsIgate = dto.aprsIsIgate;
    if (dto.aprsIsDigipeater !== undefined)
      communicationChannel.aprsIsDigipeater = dto.aprsIsDigipeater;
    if (dto.aprsIgateMode !== undefined)
      communicationChannel.aprsIgateMode = dto.aprsIgateMode;
    if (dto.aprsDigipeaterType !== undefined)
      communicationChannel.aprsDigipeaterType = dto.aprsDigipeaterType;
    if (dto.aprsPath !== undefined)
      communicationChannel.aprsPath = dto.aprsPath;
    if (dto.aprsServer !== undefined)
      communicationChannel.aprsServer = dto.aprsServer;

    if (dto.hfFrequencyRange !== undefined)
      communicationChannel.hfFrequencyRange = dto.hfFrequencyRange;
    if (dto.hfMode !== undefined) communicationChannel.hfMode = dto.hfMode;

    if (dto.dmrColorCode !== undefined)
      communicationChannel.dmrColorCode = dto.dmrColorCode;
    if (dto.dmrNetwork !== undefined)
      communicationChannel.dmrNetwork = dto.dmrNetwork;
    if (dto.dmrRepeaterId !== undefined)
      communicationChannel.dmrRepeaterId = dto.dmrRepeaterId;

    communicationChannel.updatedBy = [
      ...(communicationChannel.updatedBy || []),
      updatedBy,
    ];

    try {
      const saved =
        await this.communicationChannelRepository.save(communicationChannel);

      if (dto.talkgroups !== undefined) {
        // Remove existing talkgroups and replace with new ones
        await this.talkgroupRepository.delete({
          communicationChannelId: id,
        });

        if (dto.talkgroups.length > 0) {
          const talkgroups = dto.talkgroups.map((tg) => {
            const entity = new RepeaterTalkgroup();
            entity.communicationChannelId = id;
            entity.talkgroupId = tg.talkgroupId;
            entity.talkgroupName = tg.talkgroupName;
            entity.timeslot = tg.timeslot;
            entity.isStatic = tg.isStatic ?? true;
            entity.createdBy = updatedBy;
            entity.updatedBy = [];
            return entity;
          });
          saved.talkgroups = await this.talkgroupRepository.save(talkgroups);
        } else {
          saved.talkgroups = [];
        }
      }

      return saved;
    } catch (error) {
      console.error('Communication channel update error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async deactivate(
    id: string,
    updatedBy: string,
  ): Promise<BranchCommunicationChannel> {
    const communicationChannel = await this.findOne(id);

    // Check if communication channel is used in active nets
    const _netChannelRepository =
      this.communicationChannelRepository.manager.getRepository(
        NetCommunicationChannel,
      );
    const netRepository =
      this.communicationChannelRepository.manager.getRepository(Net);

    const activeNetsCount = await netRepository
      .createQueryBuilder('net')
      .innerJoin('net.communicationChannels', 'netChannel')
      .where('netChannel.communicationChannelId = :communicationChannelId', {
        communicationChannelId: id,
      })
      .andWhere('net.isActive = :isActive', { isActive: true })
      .andWhere('net.startedAt IS NOT NULL')
      .andWhere('net.endedAt IS NULL')
      .getCount();

    if (activeNetsCount > 0) {
      // Allow deactivation but warn (frontend should show warning)
      // We don't throw an error, but the response could include a warning
    }

    communicationChannel.isActive = false;
    communicationChannel.updatedBy = [
      ...(communicationChannel.updatedBy || []),
      updatedBy,
    ];

    try {
      return await this.communicationChannelRepository.save(
        communicationChannel,
      );
    } catch (error) {
      console.error('Communication channel deactivate error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async activate(
    id: string,
    updatedBy: string,
  ): Promise<BranchCommunicationChannel> {
    const communicationChannel = await this.findOne(id);

    communicationChannel.isActive = true;
    communicationChannel.updatedBy = [
      ...(communicationChannel.updatedBy || []),
      updatedBy,
    ];

    try {
      return await this.communicationChannelRepository.save(
        communicationChannel,
      );
    } catch (error) {
      console.error('Communication channel activate error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }

  async delete(id: string): Promise<void> {
    const communicationChannel = await this.findOne(id);

    try {
      await this.communicationChannelRepository.remove(communicationChannel);
    } catch (error) {
      console.error('Communication channel delete error:', error);
      throw new InternalServerErrorException('error.internal');
    }
  }
}
