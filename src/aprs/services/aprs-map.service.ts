import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
  In,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  MoreThanOrEqual,
  Not,
  Repository,
} from 'typeorm';
import { BranchCommunicationChannel } from '../../communication-channel/entities/branch-communication-channel.entity';
import { Operator } from '../../operator/entities/operator.entity';
import {
  AprsStation,
  AprsStationsResponse,
  AprsTrackResponse,
} from '../dto/aprs-station-responses';
import {
  APRS_TRACK_RANGE_HOURS,
  AprsTrackQueryDto,
} from '../dto/aprs-track-query.dto';
import { AprsConsent } from '../entities/aprs-consent.entity';
import { AprsDevice } from '../entities/aprs-device.entity';
import { AprsPosition } from '../entities/aprs-position.entity';
import { findSharingUsers, stationCallSign } from '../utils/aprs-sharing.util';
import { buildTrack } from '../utils/aprs-track.util';
import { AprsService } from './aprs.service';

const HOUR_MS = 60 * 60 * 1000;

interface VisibleStation {
  device: AprsDevice;
  callSign: string;
  baseCallSign: string;
  own: boolean;
}

/** Positions shown to others. Every response is built field by field. */
@Injectable()
export class AprsMapService {
  constructor(
    @InjectRepository(AprsConsent)
    private readonly consentRepository: Repository<AprsConsent>,
    @InjectRepository(AprsDevice)
    private readonly deviceRepository: Repository<AprsDevice>,
    @InjectRepository(AprsPosition)
    private readonly positionRepository: Repository<AprsPosition>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(BranchCommunicationChannel)
    private readonly channelRepository: Repository<BranchCommunicationChannel>,
    private readonly aprsService: AprsService,
  ) {}

  async getStations(userId: string): Promise<AprsStationsResponse> {
    await this.aprsService.requireEligible(userId);
    const visible = await this.findVisibleStations(userId);

    const stations = await this.withNewestPosition(visible, 24);
    const heard = new Set(stations.map((station) => station.callSign));
    const ownOlder = await this.withNewestPosition(
      visible.filter((station) => station.own && !heard.has(station.callSign)),
      APRS_TRACK_RANGE_HOURS['90d'],
    );
    return { stations, ownOlder };
  }

  async getTrack(
    userId: string,
    callSign: string,
    { range = '24h', since }: AprsTrackQueryDto,
  ): Promise<AprsTrackResponse> {
    await this.aprsService.requireEligible(userId);
    const sinceAt = since ? new Date(since) : null;
    if (sinceAt && Number.isNaN(sinceAt.getTime())) {
      throw new BadRequestException('error.invalidData');
    }

    const wanted = callSign.toUpperCase();
    const station = (await this.findVisibleStations(userId)).find(
      (candidate) => candidate.callSign === wanted,
    );
    if (!station) {
      throw new NotFoundException('error.notFound');
    }
    if (range !== '24h' && !station.own) {
      throw new ForbiddenException('error.forbiddenDescription');
    }

    const start = new Date(
      Date.now() - APRS_TRACK_RANGE_HOURS[range] * HOUR_MS,
    );
    const after = sinceAt && sinceAt >= start ? sinceAt : null;
    const key = { deviceId: station.device.id, callSign: station.callSign };
    const [stored, previous] = await Promise.all([
      this.positionRepository.find({
        select: { latitude: true, longitude: true, receivedAt: true },
        where: {
          ...key,
          receivedAt: after ? MoreThan(after) : MoreThanOrEqual(start),
        },
        order: { receivedAt: 'ASC' },
      }),
      after
        ? this.positionRepository.findOne({
            select: { id: true, receivedAt: true },
            where: { ...key, receivedAt: LessThanOrEqual(after) },
            order: { receivedAt: 'DESC' },
          })
        : null,
    ]);

    return {
      callSign: station.callSign,
      points: buildTrack(stored, previous?.receivedAt ?? null, range !== '24h'),
    };
  }

  /**
   * Devices of sharing users under their current call sign, without the ones
   * registered as a personal station, active or not.
   */
  private async findVisibleStations(userId: string): Promise<VisibleStation[]> {
    const users = new Map(
      (
        await findSharingUsers(this.consentRepository, this.operatorRepository)
      ).map((user) => [user.userId, user.callSign]),
    );
    if (!users.size) return [];

    const [devices, personal] = await Promise.all([
      this.deviceRepository.find({ where: { userId: In([...users.keys()]) } }),
      this.channelRepository.find({
        select: { id: true, stationCallSign: true },
        where: { ownerOperatorId: Not(IsNull()) },
      }),
    ]);
    const hidden = new Set(
      personal.map((channel) => channel.stationCallSign?.toUpperCase()),
    );

    return devices.flatMap((device) => {
      const baseCallSign = users.get(device.userId);
      if (!baseCallSign) return [];
      const callSign = stationCallSign(baseCallSign, device.ssid);
      if (hidden.has(callSign)) return [];
      return [
        { device, callSign, baseCallSign, own: device.userId === userId },
      ];
    });
  }

  /** Stations with a stored position in the window, in one query. */
  private async withNewestPosition(
    stations: VisibleStation[],
    hours: number,
  ): Promise<AprsStation[]> {
    if (!stations.length) return [];

    const positions = await this.positionRepository
      .createQueryBuilder('position')
      .distinctOn(['position.deviceId'])
      .select([
        'position.id',
        'position.deviceId',
        'position.latitude',
        'position.longitude',
        'position.receivedAt',
        'position.speedKmh',
      ])
      // Device and call sign are matched as pairs.
      .where(
        '(position.deviceId, position.callSign) IN (SELECT * FROM unnest(CAST(:deviceIds AS uuid[]), CAST(:callSigns AS text[])))',
        {
          deviceIds: stations.map((station) => station.device.id),
          callSigns: stations.map((station) => station.callSign),
        },
      )
      .andWhere('position.receivedAt >= :start', {
        start: new Date(Date.now() - hours * HOUR_MS),
      })
      .orderBy('position.deviceId')
      .addOrderBy('position.receivedAt', 'DESC')
      .getMany();
    const newest = new Map(
      positions.map((position) => [position.deviceId, position]),
    );

    return stations.flatMap((station) => {
      const position = newest.get(station.device.id);
      return position ? [this.toStation(station, position)] : [];
    });
  }

  private toStation(
    { device, callSign, baseCallSign, own }: VisibleStation,
    position: AprsPosition,
  ): AprsStation {
    return {
      callSign,
      baseCallSign,
      own,
      latitude: position.latitude,
      longitude: position.longitude,
      positionAt: position.receivedAt,
      lastHeardAt: device.lastHeardAt ?? position.receivedAt,
      speedKmh: position.speedKmh,
      symbol:
        device.lastSymbolTable && device.lastSymbolCode
          ? { table: device.lastSymbolTable, code: device.lastSymbolCode }
          : null,
      device:
        device.lastDeviceClass ||
        device.lastDeviceVendor ||
        device.lastDeviceModel
          ? {
              class: device.lastDeviceClass,
              vendor: device.lastDeviceVendor,
              model: device.lastDeviceModel,
            }
          : null,
    };
  }
}
