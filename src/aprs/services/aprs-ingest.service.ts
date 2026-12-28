import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { InjectRepository } from '@nestjs/typeorm';
import { In, LessThan, Repository } from 'typeorm';
import { distanceKm } from '../../qth/utils/maidenhead.util';
import { AprsConsent } from '../entities/aprs-consent.entity';
import { AprsDevice } from '../entities/aprs-device.entity';
import { AprsPosition } from '../entities/aprs-position.entity';
import {
  AprsHeader,
  AprsPositionFix,
  parseHeader,
  parsePosition,
} from '../utils/aprs-packet.util';

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 90;

const MIN_INTERVAL_MS = 30_000;
const STILL_INTERVAL_MS = 10 * 60_000;
const STILL_DISTANCE_KM = 0.025;

/** Packets waiting to be handled; more than this are dropped. */
const MAX_PENDING_PACKETS = 1000;
const MAX_QUEUED_ROWS = 1000;
const BATCH_SIZE = 100;
const FLUSH_MS = 2000;

type PositionRow = Omit<AprsPosition, 'id' | 'device'>;

interface StoredPoint {
  at: number;
  latitude: number;
  longitude: number;
}

/**
 * Turns accepted packets into devices and positions. Errors are logged by
 * name only: database errors carry the parameters, which hold positions.
 */
@Injectable()
export class AprsIngestService implements OnModuleDestroy {
  private readonly logger = new Logger(AprsIngestService.name);
  private readonly lastStored = new Map<string, StoredPoint>();
  private rows: PositionRow[] = [];
  private pending = 0;
  private chain: Promise<void> = Promise.resolve();
  private flushTimer: NodeJS.Timeout | null = null;
  private flushing: Promise<void> = Promise.resolve();

  constructor(
    @InjectRepository(AprsConsent)
    private readonly consentRepository: Repository<AprsConsent>,
    @InjectRepository(AprsDevice)
    private readonly deviceRepository: Repository<AprsDevice>,
    @InjectRepository(AprsPosition)
    private readonly positionRepository: Repository<AprsPosition>,
  ) {}

  /**
   * `users` maps the call signs of the connection's filter to user ids. The
   * filter is a wildcard, so only `CALL` and `CALL-SSID` are accepted.
   */
  handleLine(line: string, users: ReadonlyMap<string, string>): void {
    const header = parseHeader(line);
    if (!header) return;
    const match = /^([A-Z0-9]+)(?:-([A-Z0-9]{1,2}))?$/.exec(header.source);
    if (!match || header.source.length > 9) return;
    const userId = users.get(match[1]);
    if (!userId || this.pending >= MAX_PENDING_PACKETS) return;

    const receivedAt = new Date();
    const ssid = match[2] ?? '0';
    this.pending++;
    // One at a time, so a new SSID gives one device and throttling holds.
    this.chain = this.chain
      .then(() => this.store(userId, ssid, line, header, receivedAt))
      .catch((error: Error) => this.fail('packet', error))
      .finally(() => {
        this.pending--;
      });
  }

  private async store(
    userId: string,
    ssid: string,
    line: string,
    header: AprsHeader,
    receivedAt: Date,
  ): Promise<void> {
    const deviceId = await this.findOrCreateDevice(userId, ssid);
    if (!deviceId) return;

    const fix = parsePosition(line, header);
    await this.deviceRepository.update(
      { id: deviceId },
      {
        lastHeardAt: receivedAt,
        ...(fix && {
          lastGridSquare: fix.gridSquare,
          lastSymbolTable: fix.symbolTable,
          lastSymbolCode: fix.symbolCode,
          lastDeviceClass: fix.device?.class ?? null,
          lastDeviceVendor: fix.device?.vendor ?? null,
          lastDeviceModel: fix.device?.model ?? null,
        }),
      },
    );
    if (!fix || !(await this.isWorthStoring(deviceId, fix, receivedAt))) return;

    this.enqueue({
      deviceId,
      callSign: header.source,
      receivedAt,
      latitude: fix.latitude,
      longitude: fix.longitude,
      ambiguity: fix.ambiguity,
      courseDeg: fix.courseDeg,
      speedKmh: fix.speedKmh,
      altitudeM: fix.altitudeM,
      gridSquare: fix.gridSquare,
      symbolTable: fix.symbolTable,
      symbolCode: fix.symbolCode,
      comment: fix.comment,
      tocall: fix.tocall,
      deviceClass: fix.device?.class ?? null,
      deviceVendor: fix.device?.vendor ?? null,
      deviceModel: fix.device?.model ?? null,
      ...fix.path,
      // Postgres text cannot hold NUL.
      // eslint-disable-next-line no-control-regex
      raw: Buffer.from(line, 'latin1').toString('utf8').replace(/\x00/g, ''),
    });
  }

  /** Null when the user has no consent: nothing is stored without it. */
  private async findOrCreateDevice(
    userId: string,
    ssid: string,
  ): Promise<string | null> {
    const where = { userId, ssid };
    const known = await this.deviceRepository.findOne({ where });
    if (known) return known.id;
    if (!(await this.consentRepository.existsBy({ userId }))) return null;

    await this.deviceRepository
      .createQueryBuilder()
      .insert()
      .values({ userId, ssid, createdBy: 'aprs-ingest', updatedBy: [] })
      .orIgnore()
      .execute();
    return (await this.deviceRepository.findOne({ where }))?.id ?? null;
  }

  /** At most one point per 30 s, and per 10 min while within 25 m. */
  private async isWorthStoring(
    deviceId: string,
    fix: AprsPositionFix,
    receivedAt: Date,
  ): Promise<boolean> {
    let last = this.lastStored.get(deviceId);
    if (!last) {
      const row = await this.positionRepository.findOne({
        where: { deviceId },
        order: { receivedAt: 'DESC' },
      });
      if (row) {
        last = {
          at: row.receivedAt.getTime(),
          latitude: row.latitude,
          longitude: row.longitude,
        };
      }
    }
    const at = receivedAt.getTime();
    if (last) {
      const age = at - last.at;
      const moved = distanceKm(
        { lat: last.latitude, lng: last.longitude },
        { lat: fix.latitude, lng: fix.longitude },
      );
      if (
        age < MIN_INTERVAL_MS ||
        (moved < STILL_DISTANCE_KM && age < STILL_INTERVAL_MS)
      ) {
        this.lastStored.set(deviceId, last);
        return false;
      }
    }
    this.lastStored.set(deviceId, {
      at,
      latitude: fix.latitude,
      longitude: fix.longitude,
    });
    return true;
  }

  private enqueue(row: PositionRow): void {
    if (this.rows.length >= MAX_QUEUED_ROWS) this.rows.shift();
    this.rows.push(row);
    if (this.rows.length >= BATCH_SIZE) {
      void this.flush();
    } else {
      this.flushTimer ??= setTimeout(() => void this.flush(), FLUSH_MS);
    }
  }

  private flush(): Promise<void> {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = null;
    this.flushing = this.flushing
      .then(() => this.insertQueued())
      .catch((error: Error) => this.fail('batch', error));
    return this.flushing;
  }

  private async insertQueued(): Promise<void> {
    const batch = this.rows.splice(0);
    // A device can be deleted between the check and the insert: check again.
    for (let attempt = 0; batch.length && attempt < 2; attempt++) {
      const devices = await this.deviceRepository.find({
        select: { id: true },
        where: { id: In([...new Set(batch.map((row) => row.deviceId))]) },
      });
      const alive = new Set(devices.map((device) => device.id));
      const rows = batch.filter((row) => alive.has(row.deviceId));
      if (!rows.length) return;
      try {
        await this.positionRepository.insert(rows);
        return;
      } catch (error) {
        if (attempt) throw error;
      }
    }
  }

  @Cron('45 3 * * *', { name: 'aprs-retention', timeZone: 'Europe/Istanbul' })
  async deleteExpired(): Promise<void> {
    const limit = new Date(Date.now() - RETENTION_DAYS * DAY_MS);
    await this.positionRepository.delete({ receivedAt: LessThan(limit) });
    await this.deviceRepository.update(
      { lastHeardAt: LessThan(limit) },
      {
        lastHeardAt: null,
        lastGridSquare: null,
        lastSymbolTable: null,
        lastSymbolCode: null,
        lastDeviceClass: null,
        lastDeviceVendor: null,
        lastDeviceModel: null,
      },
    );
    this.lastStored.clear();
  }

  async onModuleDestroy(): Promise<void> {
    await this.chain;
    await this.flush();
  }

  private fail(what: string, error: Error): void {
    this.logger.warn(`APRS ${what} could not be stored: ${error.name}`);
  }
}
