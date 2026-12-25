import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Not, Repository } from 'typeorm';
import { LogbookEntry } from '../entities/logbook-entry.entity';
import { LogbookEntrySource } from '../enums/logbook-entry-source.enum';
import { LogbookEntryStatus } from '../enums/logbook-entry-status.enum';
import { Operator } from '../../operator/entities/operator.entity';
import { OperatorCallSign } from '../../operator/entities/operator-call-sign.entity';
import {
  periodCovers,
  toIstanbulDate,
} from '../../operator/utils/call-sign-period.util';
import { Attendee } from '../../net/entities/attendee.entity';
import { CreateLogbookEntryDto } from '../dto/create-logbook-entry.dto';
import { UpdateLogbookEntryDto } from '../dto/update-logbook-entry.dto';
import { LogbookQueryDto } from '../dto/logbook-query.dto';
import { LogbookMatchingService } from './logbook-matching.service';
import {
  extractPlainCallSign,
  isValidCallSignFormat,
} from '../../shared/utils/call-sign.util';
import { isValidBand, bandFromFrequency } from '../constants/adif-bands';
import { normalizeMode } from '../utils/mode.util';
import { parseAdifBuffer, adifDateTimeToUtc } from '../utils/adif-parser.util';
import { buildFacet } from '../../shared/utils/facets';
import { QsoLocationService } from '../../stats/services/qso-location.service';
import {
  LogbookSummary,
  summarizeLogbook,
} from '../utils/logbook-summary.util';

const IMPORT_MAX_RECORDS = 1000;

interface NormalizeInput {
  stationCallSign?: string | null;
  counterpartCallSign?: string | null;
  qsoAt?: Date | null;
  band?: string | null;
  frequencyMhz?: number | null;
  mode?: string | null;
  submode?: string | null;
  rstSent?: string | null;
  rstRcvd?: string | null;
  comment?: string | null;
}

const SKIP_TO_ERROR: Record<string, string> = {
  missingField: 'error.invalidData',
  invalidCallSign: 'error.callSignInvalid',
  invalidDate: 'error.invalidData',
  invalidBand: 'error.logbookBandRequired',
  invalidMode: 'error.logbookInvalidMode',
  stationMismatch: 'error.logbookStationMismatch',
  selfQso: 'error.logbookSelfQso',
  futureQso: 'error.logbookFutureQso',
  duplicate: 'error.logbookDuplicate',
};

@Injectable()
export class LogbookService {
  constructor(
    @InjectRepository(LogbookEntry)
    private readonly entryRepository: Repository<LogbookEntry>,
    @InjectRepository(Operator)
    private readonly operatorRepository: Repository<Operator>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
    private readonly matchingService: LogbookMatchingService,
    private readonly qsoLocationService: QsoLocationService,
    @InjectRepository(OperatorCallSign)
    private readonly callSignRepository: Repository<OperatorCallSign>,
  ) {}

  /** The owner's logbook: own entries plus çevrim records, unfiltered. */
  async findItems(
    ownerId: string,
    from: Date | null = null,
    to: Date | null = null,
  ) {
    const entryQb = this.entryRepository
      .createQueryBuilder('entry')
      .leftJoinAndSelect('entry.attendee', 'entryAttendee')
      .leftJoinAndSelect('entryAttendee.net', 'entryNet')
      .where('entry.operatorId = :ownerId', { ownerId });
    if (from) entryQb.andWhere('entry.qsoAt >= :from', { from });
    if (to) entryQb.andWhere('entry.qsoAt <= :to', { to });

    const entries = await entryQb.getMany();

    // Çevrim records: attendees whose net has a call sign and no entry links.
    const used = await this.entryRepository.find({
      where: { operatorId: ownerId, attendeeId: Not(IsNull()) },
      select: { attendeeId: true },
    });
    const usedIds = used.map((u) => u.attendeeId);

    const netQb = this.attendeeRepository
      .createQueryBuilder('attendee')
      .innerJoinAndSelect('attendee.net', 'net')
      .innerJoin('attendee.operator', 'operator')
      .innerJoin('net.operator', 'netOperator')
      .where('operator.id = :ownerId', { ownerId })
      .andWhere('netOperator.id <> operator.id')
      .andWhere('UPPER(net.callSign) <> UPPER(operator.callSign)')
      .andWhere('net.callSign IS NOT NULL')
      .andWhere('net.startedAt IS NOT NULL');
    if (usedIds.length > 0) {
      netQb.andWhere('attendee.id NOT IN (:...usedIds)', { usedIds });
    }
    if (from) netQb.andWhere('net.startedAt >= :from', { from });
    if (to) netQb.andWhere('net.startedAt <= :to', { to });

    const netRecords = await netQb.getMany();

    return [
      ...entries.map((e) => this.mapEntry(e)),
      ...netRecords.map((a) => this.mapNetRecord(a)),
    ];
  }

  async list(userId: string, query: LogbookQueryDto) {
    const owner = await this.getOwner(userId);
    const pageNumber = query.pageNumber ?? 1;
    const pageSize = query.pageSize ?? 50;
    const skip = (pageNumber - 1) * pageSize;
    const from = query.from ? new Date(query.from) : null;
    const to = query.to ? new Date(query.to) : null;

    const items = await this.findItems(owner.id, from, to);
    const filtered = items.filter((item) => {
      const itemStatus =
        String(item.status) === 'NET_RECORD' ||
        String(item.status) === String(LogbookEntryStatus.NET_VERIFIED)
          ? 'NET'
          : item.status;
      return (
        (!query.status || itemStatus === query.status) &&
        (!query.band || item.band === query.band) &&
        (!query.mode || item.mode === query.mode) &&
        (!query.search ||
          item.counterpartCallSign
            .toLowerCase()
            .includes(query.search.toLowerCase()))
      );
    });
    const matches = (
      item: (typeof items)[number],
      omit?: 'status' | 'band' | 'mode',
    ) => {
      const itemStatus =
        String(item.status) === 'NET_RECORD' ||
        String(item.status) === String(LogbookEntryStatus.NET_VERIFIED)
          ? 'NET'
          : item.status;
      return (
        (omit === 'status' || !query.status || itemStatus === query.status) &&
        (omit === 'band' || !query.band || item.band === query.band) &&
        (omit === 'mode' || !query.mode || item.mode === query.mode) &&
        (!query.search ||
          item.counterpartCallSign
            .toLowerCase()
            .includes(query.search.toLowerCase()))
      );
    };
    const facets =
      pageNumber === 1
        ? {
            status: buildFacet(
              items.filter((item) => matches(item, 'status')),
              (item) =>
                String(item.status) === 'NET_RECORD' ||
                String(item.status) === String(LogbookEntryStatus.NET_VERIFIED)
                  ? 'NET'
                  : item.status,
              [
                { value: 'UNCONFIRMED' },
                { value: 'CONFIRMED' },
                { value: 'NET' },
              ],
            ),
            band: buildFacet(
              items.filter((item) => matches(item, 'band')),
              (item) => item.band,
            ),
            mode: buildFacet(
              items.filter((item) => matches(item, 'mode')),
              (item) => item.mode,
            ),
          }
        : undefined;
    filtered.sort((a, b) => {
      const callSignCompare = a.counterpartCallSign.localeCompare(
        b.counterpartCallSign,
      );
      const timeCompare = this.timeOf(a).getTime() - this.timeOf(b).getTime();
      if (query.sort === 'callSign')
        return callSignCompare || a.id.localeCompare(b.id);
      return (
        (query.sort === 'oldest' ? timeCompare : -timeCompare) ||
        a.id.localeCompare(b.id)
      );
    });

    return {
      data: filtered.slice(skip, skip + pageSize),
      total: filtered.length,
      ...(facets ? { facets } : {}),
    };
  }

  async summary(userId: string): Promise<LogbookSummary> {
    const owner = await this.getOwner(userId);
    const items = await this.findItems(owner.id);
    const locations = await this.qsoLocationService.resolve(
      items.map((i) => ({ callSign: i.counterpartCallSign, at: i.qsoAt })),
    );
    return summarizeLogbook(
      items.map((i, n) => ({
        status: i.status,
        qsoAt: i.qsoAt,
        location: locations[n],
      })),
      new Date(),
    );
  }

  async create(
    userId: string,
    dto: CreateLogbookEntryDto,
  ): Promise<LogbookEntry> {
    const owner = await this.getOwner(userId);
    const res = await this.normalizeInput(
      owner,
      this.fromCreateDto(dto),
      LogbookEntrySource.MANUAL,
    );
    if (res.error) throw new BadRequestException(SKIP_TO_ERROR[res.error]);
    const entry = res.entry;
    await this.assertNotDuplicate(owner.id, entry);
    entry.createdBy = userId;
    entry.updatedBy = [];
    const saved = await this.entryRepository.save(entry);
    await this.matchingService.matchEntry(saved);
    return this.entryRepository.findOne({
      where: { id: saved.id },
    });
  }

  async update(
    userId: string,
    id: string,
    dto: UpdateLogbookEntryDto,
  ): Promise<LogbookEntry> {
    const owner = await this.getOwner(userId);
    const entry = await this.findOwnedEntry(owner.id, id);
    if (entry.status !== LogbookEntryStatus.UNCONFIRMED) {
      throw new BadRequestException('error.logbookEntryLocked');
    }

    const res = await this.normalizeInput(
      owner,
      {
        counterpartCallSign:
          dto.counterpartCallSign ?? entry.counterpartCallSign,
        qsoAt: dto.qsoAt ? new Date(dto.qsoAt) : entry.qsoAt,
        // A new frequency without an explicit band re-derives the band.
        band:
          dto.band !== undefined
            ? dto.band
            : dto.frequencyMhz !== undefined
              ? null
              : entry.band,
        frequencyMhz:
          dto.frequencyMhz !== undefined
            ? dto.frequencyMhz
            : entry.frequencyMhz,
        mode: dto.mode ?? entry.rawMode,
        submode: dto.submode !== undefined ? dto.submode : entry.submode,
        rstSent: dto.rstSent !== undefined ? dto.rstSent : entry.rstSent,
        rstRcvd: dto.rstRcvd !== undefined ? dto.rstRcvd : entry.rstRcvd,
        comment: dto.comment !== undefined ? dto.comment : entry.comment,
      },
      entry.source,
    );
    if (res.error) throw new BadRequestException(SKIP_TO_ERROR[res.error]);
    const next = res.entry;
    entry.stationCallSign = next.stationCallSign;
    entry.stationPlain = next.stationPlain;
    entry.counterpartCallSign = next.counterpartCallSign;
    entry.counterpartPlain = next.counterpartPlain;
    entry.qsoAt = next.qsoAt;
    entry.band = next.band;
    entry.mode = next.mode;
    entry.rawMode = next.rawMode;
    entry.submode = next.submode;
    entry.frequencyMhz = next.frequencyMhz;
    entry.rstSent = next.rstSent;
    entry.rstRcvd = next.rstRcvd;
    entry.comment = next.comment;
    entry.updatedBy = [...(entry.updatedBy || []), userId];
    await this.assertNotDuplicate(owner.id, entry, entry.id);
    // Conditional write: an entry confirmed in the meantime stays untouched.
    const written = await this.entryRepository.update(
      { id: entry.id, status: LogbookEntryStatus.UNCONFIRMED },
      {
        stationCallSign: entry.stationCallSign,
        stationPlain: entry.stationPlain,
        counterpartCallSign: entry.counterpartCallSign,
        counterpartPlain: entry.counterpartPlain,
        qsoAt: entry.qsoAt,
        band: entry.band,
        mode: entry.mode,
        rawMode: entry.rawMode,
        submode: entry.submode,
        frequencyMhz: entry.frequencyMhz,
        rstSent: entry.rstSent,
        rstRcvd: entry.rstRcvd,
        comment: entry.comment,
        updatedBy: entry.updatedBy,
      },
    );
    if (!written.affected) {
      throw new BadRequestException('error.logbookEntryLocked');
    }
    await this.matchingService.matchEntry(entry);
    return this.entryRepository.findOne({
      where: { id: entry.id },
    });
  }

  async remove(userId: string, id: string): Promise<void> {
    const owner = await this.getOwner(userId);
    const entry = await this.findOwnedEntry(owner.id, id);
    if (entry.status !== LogbookEntryStatus.UNCONFIRMED) {
      throw new BadRequestException('error.logbookEntryLocked');
    }
    const deleted = await this.entryRepository.delete({
      id,
      status: LogbookEntryStatus.UNCONFIRMED,
    });
    if (!deleted.affected) {
      throw new BadRequestException('error.logbookEntryLocked');
    }
  }

  async import(userId: string, file: Express.Multer.File | undefined) {
    const owner = await this.getOwner(userId);
    if (!file) throw new BadRequestException('error.noFileUploaded');
    const records = parseAdifBuffer(file.buffer);
    if (records.length > IMPORT_MAX_RECORDS) {
      throw new BadRequestException('error.logbookImportTooLarge');
    }

    let imported = 0;
    let confirmed = 0;
    let netVerified = 0;
    const skipped: { record: number; callSign: string; reason: string }[] = [];

    for (const rec of records) {
      const callSign = rec.fields['CALL'] ?? '';
      const res = await this.normalizeInput(
        owner,
        {
          stationCallSign:
            rec.fields['STATION_CALLSIGN'] ??
            rec.fields['OPERATOR'] ??
            undefined,
          counterpartCallSign: rec.fields['CALL'],
          qsoAt:
            adifDateTimeToUtc(rec.fields['QSO_DATE'], rec.fields['TIME_ON']) ??
            (rec.fields['QSO_DATE'] && rec.fields['TIME_ON']
              ? new Date(Number.NaN)
              : null),
          band: rec.fields['BAND'],
          frequencyMhz: rec.fields['FREQ']
            ? Number(rec.fields['FREQ'])
            : undefined,
          mode: rec.fields['MODE'],
          submode: rec.fields['SUBMODE'],
          rstSent: rec.fields['RST_SENT'],
          rstRcvd: rec.fields['RST_RCVD'],
          comment: rec.fields['COMMENT'],
        },
        LogbookEntrySource.ADIF,
      );
      if (res.error) {
        skipped.push({ record: rec.index, callSign, reason: res.error });
        continue;
      }
      const entry = res.entry;
      const dup = await this.findDuplicate(owner.id, entry);
      if (dup) {
        skipped.push({ record: rec.index, callSign, reason: 'duplicate' });
        continue;
      }
      entry.createdBy = userId;
      entry.updatedBy = [];
      let saved: LogbookEntry;
      try {
        saved = await this.entryRepository.save(entry);
      } catch {
        skipped.push({ record: rec.index, callSign, reason: 'failed' });
        continue;
      }
      await this.matchingService.matchEntry(saved);
      const updated = await this.entryRepository.findOne({
        where: { id: saved.id },
      });
      imported += 1;
      if (updated?.status === LogbookEntryStatus.CONFIRMED) confirmed += 1;
      else if (updated?.status === LogbookEntryStatus.NET_VERIFIED)
        netVerified += 1;
    }

    return { imported, confirmed, netVerified, skipped };
  }

  private async getOwner(userId: string): Promise<Operator> {
    const operator = await this.operatorRepository.findOne({
      where: { user: { id: userId } },
    });
    if (!operator) {
      throw new ForbiddenException('error.forbiddenDescription');
    }
    return operator;
  }

  private async findOwnedEntry(
    ownerId: string,
    id: string,
  ): Promise<LogbookEntry> {
    const entry = await this.entryRepository.findOne({ where: { id } });
    if (!entry || entry.operatorId !== ownerId) {
      throw new NotFoundException('error.notFound');
    }
    return entry;
  }

  private async normalizeInput(
    owner: Operator,
    input: NormalizeInput,
    source: LogbookEntrySource,
  ): Promise<{ entry?: LogbookEntry; error?: string }> {
    if (!input.counterpartCallSign || !input.counterpartCallSign.trim()) {
      return { error: 'missingField' };
    }
    const counterpartCallSign = input.counterpartCallSign.trim().toUpperCase();
    if (!isValidCallSignFormat(counterpartCallSign, { allowSlashes: true })) {
      return { error: 'invalidCallSign' };
    }
    const counterpartPlain = extractPlainCallSign(counterpartCallSign);

    if (!input.qsoAt) return { error: 'missingField' };
    const qsoAt = new Date(input.qsoAt);
    if (Number.isNaN(qsoAt.getTime())) return { error: 'invalidDate' };
    qsoAt.setSeconds(0, 0);
    if (qsoAt.getTime() > Date.now() + 5 * 60 * 1000)
      return { error: 'futureQso' };

    const stationCallSign = await this.stationCallSignAt(owner, qsoAt);
    const stationPlain = extractPlainCallSign(stationCallSign);
    // An ADIF file may name the station; a record of another station is skipped.
    const declared = (input.stationCallSign ?? '').trim().toUpperCase();
    if (declared && extractPlainCallSign(declared) !== stationPlain) {
      return { error: 'stationMismatch' };
    }
    if (counterpartPlain === stationPlain) return { error: 'selfQso' };

    let band = (input.band ?? '').trim().toLowerCase();
    const freq = input.frequencyMhz ?? null;
    if (band && !isValidBand(band)) return { error: 'invalidBand' };
    if (!band && freq != null) {
      band = bandFromFrequency(freq) ?? '';
    }
    if (!band) return { error: 'invalidBand' };
    if (freq != null) {
      const derived = bandFromFrequency(freq);
      if (derived && derived !== band) return { error: 'invalidBand' };
    }

    if (!input.mode || !input.mode.trim()) return { error: 'missingField' };
    const rawMode = input.mode.trim().toUpperCase();
    const normalized = normalizeMode(rawMode, input.submode);
    if (!normalized) return { error: 'invalidMode' };

    const entry = new LogbookEntry();
    entry.operatorId = owner.id;
    entry.stationCallSign = stationCallSign;
    entry.stationPlain = stationPlain;
    entry.counterpartCallSign = counterpartCallSign;
    entry.counterpartPlain = counterpartPlain;
    entry.qsoAt = qsoAt;
    entry.band = band;
    entry.mode = normalized.mode;
    entry.rawMode = rawMode;
    entry.submode = normalized.submode;
    entry.frequencyMhz = freq;
    entry.rstSent = input.rstSent?.trim() || null;
    entry.rstRcvd = input.rstRcvd?.trim() || null;
    entry.comment = input.comment?.trim() || null;
    entry.source = source;
    entry.status = LogbookEntryStatus.UNCONFIRMED;
    return { entry };
  }

  /** The owner's call sign on the QSO day; the current one if none covers it. */
  private async stationCallSignAt(
    owner: Operator,
    qsoAt: Date,
  ): Promise<string> {
    const periods = await this.callSignRepository.find({
      where: { operatorId: owner.id },
    });
    const date = toIstanbulDate(qsoAt);
    const period = periods.find((p) => periodCovers(p, date));
    return (period?.callSign ?? owner.callSign).toUpperCase();
  }

  private fromCreateDto(dto: CreateLogbookEntryDto): NormalizeInput {
    return {
      counterpartCallSign: dto.counterpartCallSign,
      qsoAt: new Date(dto.qsoAt),
      band: dto.band,
      frequencyMhz: dto.frequencyMhz,
      mode: dto.mode,
      submode: dto.submode,
      rstSent: dto.rstSent,
      rstRcvd: dto.rstRcvd,
      comment: dto.comment,
    };
  }

  private findDuplicate(ownerId: string, entry: LogbookEntry) {
    return this.entryRepository.findOne({
      where: {
        operatorId: ownerId,
        counterpartPlain: entry.counterpartPlain,
        band: entry.band,
        mode: entry.mode,
        qsoAt: entry.qsoAt,
      },
    });
  }

  private async assertNotDuplicate(
    ownerId: string,
    entry: LogbookEntry,
    excludeId?: string,
  ): Promise<void> {
    const dup = await this.findDuplicate(ownerId, entry);
    if (dup && dup.id !== excludeId) {
      throw new ConflictException('error.logbookDuplicate');
    }
  }

  private applyEntryStatus(
    qb: ReturnType<Repository<LogbookEntry>['createQueryBuilder']>,
    status?: 'UNCONFIRMED' | 'CONFIRMED' | 'NET',
  ): void {
    if (status === 'UNCONFIRMED')
      qb.andWhere('entry.status = :s', { s: LogbookEntryStatus.UNCONFIRMED });
    else if (status === 'CONFIRMED')
      qb.andWhere('entry.status = :s', { s: LogbookEntryStatus.CONFIRMED });
    else if (status === 'NET')
      qb.andWhere('entry.status = :s', { s: LogbookEntryStatus.NET_VERIFIED });
  }

  private mapEntry(e: LogbookEntry) {
    return {
      kind: 'entry',
      id: e.id,
      status: e.status,
      counterpartCallSign: e.counterpartCallSign,
      stationCallSign: e.stationCallSign,
      band: e.band,
      mode: e.mode,
      submode: e.submode,
      qsoAt: e.qsoAt,
      frequencyMhz: e.frequencyMhz,
      rstSent: e.rstSent,
      rstRcvd: e.rstRcvd,
      comment: e.comment,
      source: e.source,
      confirmedAt: e.confirmedAt,
      netId: e.attendee?.net?.id ?? null,
      netName: e.attendee?.net?.name ?? null,
    };
  }

  private mapNetRecord(a: Attendee) {
    return {
      kind: 'net',
      id: a.id,
      status: 'NET_RECORD',
      counterpartCallSign: a.net.callSign,
      band: null,
      mode: null,
      submode: null,
      qsoAt: a.net.startedAt,
      frequencyMhz: null,
      rstSent: null,
      rstRcvd: null,
      comment: null,
      netId: a.net.id,
      netName: a.net.name,
    };
  }

  private timeOf(item: { qsoAt: Date }): Date {
    return item.qsoAt;
  }
}
