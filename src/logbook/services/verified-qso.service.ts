import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { LogbookEntry } from '../entities/logbook-entry.entity';
import { LogbookEntryStatus } from '../enums/logbook-entry-status.enum';
import { Attendee } from '../../net/entities/attendee.entity';
import { extractPlainCallSign } from '../../shared/utils/call-sign.util';

export interface VerifiedQso {
  operatorId: string;
  counterpartPlain: string;
  band: string | null;
  mode: string | null;
  at: Date;
  source: 'net' | 'match';
  refId: string;
  netId: string | null;
}

/**
 * Flat list of verified QSOs for contest scoring (Plan 4).
 * - source 'net': every attendee whose çevrim has a call sign and started in
 *   [from, to). NET_VERIFIED entries are not returned separately.
 * - source 'match': every CONFIRMED entry with qsoAt in [from, to).
 */
@Injectable()
export class VerifiedQsoService {
  constructor(
    @InjectRepository(LogbookEntry)
    private readonly entryRepository: Repository<LogbookEntry>,
    @InjectRepository(Attendee)
    private readonly attendeeRepository: Repository<Attendee>,
  ) {}

  async getVerifiedQsos(opts: {
    from: Date;
    to: Date;
    operatorIds?: string[];
  }): Promise<VerifiedQso[]> {
    const { from, to, operatorIds } = opts;
    const result: VerifiedQso[] = [];

    const attendeeQb = this.attendeeRepository
      .createQueryBuilder('attendee')
      .innerJoinAndSelect('attendee.net', 'net')
      .innerJoinAndSelect('attendee.operator', 'operator')
      .innerJoin('net.operator', 'netOperator')
      .where('net.callSign IS NOT NULL')
      // The net manager's own attendee row is not a QSO with their own station.
      .andWhere('netOperator.id <> operator.id')
      .andWhere('net.startedAt IS NOT NULL')
      .andWhere('net.startedAt >= :from AND net.startedAt < :to', { from, to });
    if (operatorIds && operatorIds.length > 0) {
      attendeeQb.andWhere('operator.id IN (:...operatorIds)', { operatorIds });
    }
    const attendees = await attendeeQb.getMany();
    for (const a of attendees) {
      const stationPlain = extractPlainCallSign(a.net.callSign);
      // A QSO with one's own call sign never counts.
      if (
        stationPlain === extractPlainCallSign(a.callSign ?? '') ||
        stationPlain === extractPlainCallSign(a.operator.callSign ?? '')
      ) {
        continue;
      }
      result.push({
        operatorId: a.operator.id,
        counterpartPlain: stationPlain,
        band: null,
        mode: null,
        at: a.net.startedAt,
        source: 'net',
        refId: a.id,
        netId: a.net.id,
      });
    }

    const entryQb = this.entryRepository
      .createQueryBuilder('e')
      .where('e.status = :status', { status: LogbookEntryStatus.CONFIRMED })
      .andWhere('e.qsoAt >= :from AND e.qsoAt < :to', { from, to });
    if (operatorIds && operatorIds.length > 0) {
      entryQb.andWhere('e.operatorId IN (:...operatorIds)', { operatorIds });
    }
    const entries = await entryQb.getMany();
    for (const e of entries) {
      result.push({
        operatorId: e.operatorId,
        counterpartPlain: e.counterpartPlain,
        band: e.band,
        mode: e.mode,
        at: e.qsoAt,
        source: 'match',
        refId: e.id,
        netId: null,
      });
    }

    return result;
  }
}
