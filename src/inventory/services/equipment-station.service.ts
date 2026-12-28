import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, In, Repository } from 'typeorm';
import { AprsService } from '../../aprs/services/aprs.service';
import { BranchCommunicationChannel } from '../../communication-channel/entities/branch-communication-channel.entity';
import { CommunicationChannelType } from '../../communication-channel/enums/communication-channel-type.enum';
import { withCanonicalLocation } from '../../qth/utils/location.util';
import { StationInputDto } from '../dto/station-input.dto';
import { Equipment } from '../entities/equipment.entity';
import { OwnerType } from '../enums/owner-type.enum';

/** APRS frequency of Türkiye (MHz). */
const STATION_FREQUENCY = 144.8;
const MAX_CALL_SIGN_LENGTH = 9;
const SSID_SUFFIX = /-(\d{1,2})$/;

export type StationActor = {
  userId: string;
  isSuperAdmin: boolean;
  operatorId?: string | null;
};

/** The personal station of a piece of equipment, stored as a channel. */
@Injectable()
export class EquipmentStationService {
  constructor(
    @InjectRepository(BranchCommunicationChannel)
    private readonly channelRepository: Repository<BranchCommunicationChannel>,
    private readonly aprsService: AprsService,
  ) {}

  /**
   * Creates, updates or (null) deletes the station, inside the transaction that
   * saves the equipment.
   */
  async apply(
    manager: EntityManager,
    equipment: Equipment,
    input: StationInputDto | null | undefined,
    actor: StationActor,
  ): Promise<void> {
    if (input === undefined) return;

    const existing = await manager.findOne(BranchCommunicationChannel, {
      where: { equipmentId: equipment.id },
    });
    if (input === null && !existing) return;

    const isOwner =
      equipment.ownerType === OwnerType.OPERATOR &&
      !!actor.operatorId &&
      equipment.operatorId === actor.operatorId;
    const allowed = existing ? isOwner || actor.isSuperAdmin : isOwner;
    if (!allowed) {
      throw new ForbiddenException('error.stationNotOwner');
    }

    if (input === null) {
      await manager.delete(BranchCommunicationChannel, { id: existing.id });
      return;
    }

    // The base call sign is fixed when the station is created.
    let baseCallSign = existing?.stationCallSign.replace(SSID_SUFFIX, '');
    if (!existing) {
      baseCallSign = (await this.aprsService.requireEligible(actor.userId))
        .callSign;
      if (input.publicConsent !== true) {
        throw new BadRequestException('error.stationConsentRequired');
      }
    }

    if (
      (!input.isIgate && !input.isDigipeater) ||
      (input.isIgate && !input.igateMode)
    ) {
      throw new BadRequestException('error.invalidData');
    }

    const ssid = Number(input.ssid);
    const stationCallSign = ssid ? `${baseCallSign}-${ssid}` : baseCallSign;
    if (stationCallSign.length > MAX_CALL_SIGN_LENGTH) {
      throw new BadRequestException('error.invalidData');
    }
    const holder = await manager.findOne(BranchCommunicationChannel, {
      where: { stationCallSign },
    });
    if (holder && holder.id !== existing?.id) {
      throw new ConflictException('error.stationCallSignInUse');
    }

    const location =
      input.country || input.city
        ? withCanonicalLocation({
            country: input.country,
            city: input.city,
            district: input.district,
          })
        : { country: null, city: null, district: input.district ?? null };

    const station =
      existing ??
      manager.create(BranchCommunicationChannel, {
        branchId: null,
        equipmentId: equipment.id,
        ownerOperatorId: equipment.operatorId,
        type: CommunicationChannelType.APRS,
        isActive: true,
        createdBy: actor.userId,
        updatedBy: [],
      });
    Object.assign(station, {
      ...location,
      stationCallSign,
      latitude: input.latitude,
      longitude: input.longitude,
      aprsFrequency: STATION_FREQUENCY,
      aprsIsIgate: input.isIgate,
      aprsIgateMode: input.isIgate ? input.igateMode : null,
      aprsIsDigipeater: input.isDigipeater,
      aprsPath: input.isDigipeater ? input.aprsPath?.trim() || null : null,
    });
    if (existing) {
      station.updatedBy = [...(station.updatedBy || []), actor.userId];
    }

    try {
      await manager.save(BranchCommunicationChannel, station);
    } catch (error) {
      // Lost a race for the call sign.
      if (
        error?.driverError?.constraint ===
        'UQ_branch_communication_channels_stationCallSign'
      ) {
        throw new ConflictException('error.stationCallSignInUse');
      }
      throw error;
    }
  }

  /** Adds `station` to each item; a passive one only for its owner. */
  async attach<T extends Equipment>(items: T[], actor: StationActor) {
    const rows = items.length
      ? await this.channelRepository.find({
          where: { equipmentId: In(items.map((item) => item.id)) },
        })
      : [];
    const byEquipment = new Map(rows.map((row) => [row.equipmentId, row]));
    return items.map((item) => {
      const row = byEquipment.get(item.id);
      const visible =
        !!row &&
        (row.isActive ||
          actor.isSuperAdmin ||
          (!!actor.operatorId && row.ownerOperatorId === actor.operatorId));
      return Object.assign(item, {
        station: visible ? toStation(row) : null,
      });
    });
  }
}

function toStation(row: BranchCommunicationChannel) {
  return {
    channelId: row.id,
    stationCallSign: row.stationCallSign,
    ssid: row.stationCallSign.match(SSID_SUFFIX)?.[1] ?? '0',
    isIgate: row.aprsIsIgate,
    igateMode: row.aprsIgateMode,
    isDigipeater: row.aprsIsDigipeater,
    aprsPath: row.aprsPath,
    // Decimal columns arrive as strings.
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    country: row.country,
    city: row.city,
    district: row.district,
    isActive: row.isActive,
  };
}
